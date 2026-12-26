// Instagram channel (roadmap #35): calls to the Instagram API with
// Instagram Login (graph.instagram.com). Server only; tokens are the
// account's long-lived Instagram user access token.

import { metaApiVersion } from '@/lib/whatsapp/meta-version'

export const IG_GRAPH_HOST = 'https://graph.instagram.com'

export function igApiBase(version: string = metaApiVersion()): string {
  return `${IG_GRAPH_HOST}/${version}`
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

/** Ask Instagram to send this account's messages and comments to our webhook. */
export async function subscribeToMessages(token: string, fetchImpl: FetchLike = fetch): Promise<void> {
  await call<{ success?: boolean }>(
    `${igApiBase()}/me/subscribed_apps?subscribed_fields=messages,comments`,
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
      `${igApiBase()}/${igsid}?fields=name,username,profile_pic`,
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
    `${igApiBase()}/me/messages`,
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
      `${igApiBase()}/me/messages`,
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
  if (err.code === 190 || m.includes('access token')) return 'The Instagram connection has expired. Reconnect Instagram in Settings.'
  if (m.includes('outside of allowed window') || err.code === 10 || m.includes('24 hour')) {
    return 'Instagram only allows replies within 24 hours of the customer\u2019s last message.'
  }
  if (m.includes('capability') || err.code === 3) return 'Your Meta app needs Instagram messaging approved before it can send to this person.'
  return err.message
}
