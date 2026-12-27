// Instagram channel (roadmap #35): calls to the Instagram API. Server only.
//
// Two kinds of token work:
//  - Instagram Login: a long-lived Instagram user token ("IG…"), used on
//    graph.instagram.com with /me, renewed every 60 days.
//  - Unified Login (the only setup Meta offers new apps): a business
//    system-user token ("EAA…") that never expires, used on
//    graph.facebook.com with the Instagram account id instead of /me.

import { metaApiVersion } from '@/lib/whatsapp/meta-version'
import { parseAppSecrets } from '@/lib/whatsapp/webhook-signature'

export const IG_GRAPH_HOST = 'https://graph.instagram.com'

export const FB_GRAPH_HOST = 'https://graph.facebook.com'

export function igApiBase(version: string = metaApiVersion()): string {
  return `${IG_GRAPH_HOST}/${version}`
}

/** Instagram Login tokens start with "IG"; anything else is a Facebook-side (Unified Login) token. */
export function isInstagramLoginToken(token: string): boolean {
  return token.startsWith('IG')
}

/** API base for this token. */
export function igBase(token: string, version: string = metaApiVersion()): string {
  return isInstagramLoginToken(token) ? `${IG_GRAPH_HOST}/${version}` : `${FB_GRAPH_HOST}/${version}`
}

// Unified Login tokens can't use /me for the Instagram account, so the
// account id is remembered whenever a token is loaded from the database.
const accountByToken = new Map<string, string>()

export function rememberIgAccount(token: string, igUserId: string): void {
  if (!isInstagramLoginToken(token) && /^\d{5,30}$/.test(igUserId)) accountByToken.set(token, igUserId)
}

/** The path segment for the business account: "me", or its id for Unified Login tokens. */
export function igMe(token: string): string {
  if (isInstagramLoginToken(token)) return 'me'
  const id = accountByToken.get(token)
  if (!id) throw new InstagramApiError('Instagram account unknown for this token', 400)
  return id
}

/** A failed Instagram call, with Meta's own message when there is one. */
export class InstagramApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null = null
  ) {
    super(message)
    this.name = 'InstagramApiError'
  }
}

export type FetchLike = typeof fetch

/**
 * Instagram ids can be longer than a JavaScript number holds exactly
 * (17841400000000001 becomes ...000). Quote any bare 16+ digit number
 * before parsing so ids arrive as exact strings.
 */
export function parseJsonKeepingBigIds(text: string): Record<string, unknown> {
  if (!text) return {}
  try {
    return JSON.parse(text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"')) as Record<string, unknown>
  } catch {
    return {}
  }
}

export async function call<T>(url: string, init: RequestInit, fetchImpl: FetchLike): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15_000) })
  } catch (err) {
    throw new InstagramApiError(err instanceof Error ? err.message : 'Network error', 0)
  }
  const body = parseJsonKeepingBigIds(await res.text().catch(() => '')) as { error?: { message?: string; code?: number } } & T
  if (!res.ok || body.error) {
    throw new InstagramApiError(body.error?.message ?? `Instagram API error ${res.status}`, res.status, body.error?.code ?? null)
  }
  return body
}

export interface IgProfile {
  igUserId: string
  username: string | null
  name: string | null
  profilePictureUrl: string | null
}

/** The professional account a token belongs to. Also checks the token works. */
export async function fetchIgProfile(token: string, fetchImpl: FetchLike = fetch): Promise<IgProfile> {
  if (!isInstagramLoginToken(token)) return fetchUnifiedProfile(token, fetchImpl)
  const url = `${igApiBase()}/me?fields=user_id,username,name,profile_picture_url`
  const body = await call<{ user_id?: string | number; id?: string; username?: string; name?: string; profile_picture_url?: string }>(
    url,
    { headers: { Authorization: `Bearer ${token}` } },
    fetchImpl
  )
  const id = body.user_id != null ? String(body.user_id) : body.id
  if (!id) throw new InstagramApiError('Instagram did not return an account id', 502)
  return {
    igUserId: id,
    username: body.username ?? null,
    name: body.name ?? null,
    profilePictureUrl: body.profile_picture_url ?? null,
  }
}

/** Instagram account ids a Unified Login token was granted, read from the token's own scopes. */
export function instagramIdsFromScopes(scopes: { scope?: string; target_ids?: (string | number)[] }[] | undefined): string[] {
  const ids = new Set<string>()
  for (const s of scopes ?? []) {
    if (!s.scope?.startsWith('instagram')) continue
    for (const id of s.target_ids ?? []) ids.add(String(id))
  }
  return [...ids].filter((id) => /^\d{5,30}$/.test(id))
}

export type DebugInfo = {
  data?: { is_valid?: boolean; profile_id?: string | number; granular_scopes?: { scope?: string; target_ids?: (string | number)[] }[] }
}

/**
 * Meta only inspects a system-user token for the app itself (an app
 * access token: app id + app secret). The app id is the token's own app
 * (or META_APP_ID); the secret from META_APP_SECRET or
 * INSTAGRAM_APP_SECRET (each may hold several, comma-separated).
 */
export async function debugUnifiedToken(token: string, fetchImpl: FetchLike = fetch): Promise<DebugInfo> {
  const base = igBase(token)
  let appId = ''
  try {
    const app = await call<{ id?: string }>(`${base}/app`, { headers: { Authorization: `Bearer ${token}` } }, fetchImpl)
    appId = app.id ?? ''
  } catch {
    appId = process.env.META_APP_ID?.trim() ?? ''
  }
  const secrets = [...parseAppSecrets(process.env.META_APP_SECRET), ...parseAppSecrets(process.env.INSTAGRAM_APP_SECRET)]
  if (!appId || secrets.length === 0) {
    throw new InstagramApiError('Metawox is missing the Meta app secret (META_APP_SECRET) needed to check this token.', 500)
  }
  let lastError: unknown = null
  for (const secret of secrets) {
    try {
      return await call<DebugInfo>(
        `${base}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${appId}|${secret}`)}`,
        {},
        fetchImpl
      )
    } catch (err) {
      lastError = err
    }
  }
  throw lastError
}

/** Instagram accounts shared with a Unified Login (system-user) token. */
export async function listAssignedInstagramAccounts(token: string, fetchImpl: FetchLike = fetch): Promise<string[]> {
  const body = await call<{ data?: { id?: string | number }[] }>(
    `${igBase(token)}/me/assigned_instagram_accounts?fields=id,username&limit=25`,
    { headers: { Authorization: `Bearer ${token}` } },
    fetchImpl
  )
  return (body.data ?? []).map((a) => String(a.id ?? '')).filter((id) => /^\d{5,30}$/.test(id))
}

async function fetchUnifiedProfile(token: string, fetchImpl: FetchLike): Promise<IgProfile> {
  const base = igBase(token)
  // The accounts the business shared with the app; if Meta won't list
  // them, fall back to the token's own granted scopes.
  let ids: string[] = []
  let listError: unknown = null
  try {
    ids = await listAssignedInstagramAccounts(token, fetchImpl)
  } catch (err) {
    listError = err
  }
  if (ids.length === 0) {
    try {
      const debug = await debugUnifiedToken(token, fetchImpl)
      if (debug.data?.is_valid === false) throw new InstagramApiError('This access token is not valid', 400, 190)
      ids = instagramIdsFromScopes(debug.data?.granular_scopes)
    } catch (err) {
      throw listError ?? err
    }
  }
  const [id] = ids
  if (!id && listError) throw listError
  if (!id) {
    throw new InstagramApiError(
      'This token has no Instagram account. In your Meta app, generate it with an Instagram account selected.',
      400
    )
  }
  const body = await call<{ id?: string; username?: string; name?: string; profile_picture_url?: string }>(
    `${base}/${id}?fields=id,username,name,profile_picture_url`,
    { headers: { Authorization: `Bearer ${token}` } },
    fetchImpl
  )
  rememberIgAccount(token, id)
  return {
    igUserId: id,
    username: body.username ?? null,
    name: body.name ?? null,
    profilePictureUrl: body.profile_picture_url ?? null,
  }
}

/** Ask Instagram to send this account's messages and comments to our webhook. */
export async function subscribeToMessages(token: string, fetchImpl: FetchLike = fetch): Promise<void> {
  await call<{ success?: boolean }>(
    `${igBase(token)}/${igMe(token)}/subscribed_apps?subscribed_fields=messages,comments`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
    fetchImpl
  )
}

/** Swap a long-lived token for a fresh one (valid another 60 days). */
export async function refreshLongLivedToken(
  token: string,
  fetchImpl: FetchLike = fetch
): Promise<{ token: string; expiresAt: string }> {
  const url = `${IG_GRAPH_HOST}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`
  const body = await call<{ access_token?: string; expires_in?: number }>(url, {}, fetchImpl)
  if (!body.access_token) throw new InstagramApiError('Instagram did not return a token', 502)
  const seconds = typeof body.expires_in === 'number' ? body.expires_in : 60 * 86_400
  return { token: body.access_token, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() }
}

export interface IgUserProfile {
  name: string | null
  username: string | null
  profilePic: string | null
}

/** Name and username of someone who messaged the account. Best effort. */
export async function fetchIgUser(token: string, igsid: string, fetchImpl: FetchLike = fetch): Promise<IgUserProfile | null> {
  if (!/^\d{5,30}$/.test(igsid)) return null
  try {
    const body = await call<{ name?: string; username?: string; profile_pic?: string }>(
      `${igBase(token)}/${igsid}?fields=name,username,profile_pic`,
      { headers: { Authorization: `Bearer ${token}` } },
      fetchImpl
    )
    return { name: body.name ?? null, username: body.username ?? null, profilePic: body.profile_pic ?? null }
  } catch {
    return null
  }
}

export interface IgQuickReply {
  /** Shown on the chip (Instagram allows 20 characters). */
  title: string
  /** Sent back in the webhook when tapped. */
  payload: string
}

export type IgOutgoing =
  | { kind: 'text'; text: string; quickReplies?: IgQuickReply[] }
  | { kind: 'image' | 'video' | 'audio' | 'file'; url: string }

/** Send a DM. Returns Instagram's message id. */
export async function sendIgMessage(
  token: string,
  recipientIgsid: string,
  message: IgOutgoing,
  fetchImpl: FetchLike = fetch
): Promise<string> {
  const payload =
    message.kind === 'text'
      ? message.quickReplies?.length
        ? {
            text: message.text,
            quick_replies: message.quickReplies.map((q) => ({ content_type: 'text', title: q.title, payload: q.payload })),
          }
        : { text: message.text }
      : { attachment: { type: message.kind, payload: { url: message.url } } }
  const body = await call<{ message_id?: string; recipient_id?: string }>(
    `${igBase(token)}/${igMe(token)}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: recipientIgsid }, message: payload }),
    },
    fetchImpl
  )
  if (!body.message_id) throw new InstagramApiError('Instagram did not return a message id', 502)
  return body.message_id
}

/** Show "typing…" in the customer's Instagram chat. Best effort. */
export async function sendIgTyping(token: string, recipientIgsid: string, fetchImpl: FetchLike = fetch): Promise<void> {
  try {
    await call<{ recipient_id?: string }>(
      `${igBase(token)}/${igMe(token)}/messages`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: { id: recipientIgsid }, sender_action: 'typing_on' }),
      },
      fetchImpl
    )
  } catch {
    // Typing is cosmetic.
  }
}

/**
 * Instagram only lets a business reply within 24 hours of the customer's
 * last message (7 days with the human-agent tag, which needs Meta's
 * approval). Explain the common errors in plain words.
 */
export function explainIgError(err: unknown): string {
  if (!(err instanceof InstagramApiError)) return 'Instagram could not be reached. Please try again.'
  const m = err.message.toLowerCase()
  if (err.code === 190) return `The Instagram connection has expired or was refused (${err.message}). Reconnect Instagram in Settings.`
  if (m.includes('outside of allowed window') || err.code === 10 || m.includes('24 hour')) {
    return 'Instagram only allows replies within 24 hours of the customer\u2019s last message.'
  }
  if (m.includes('capability') || err.code === 3) return `Your Meta app isn\u2019t allowed to do this yet (${err.message}).`
  return err.message
}
