// Facebook Messenger channel: calls to the Messenger Platform (Graph API)
// with the connected Page's access token. Server only.

import { metaApiVersion } from '@/lib/whatsapp/meta-version'
import { call, debugUnifiedToken, InstagramApiError as MetaApiError, type FetchLike } from '@/lib/instagram/api'

export { MetaApiError }

export function fbApiBase(version: string = metaApiVersion()): string {
  return `https://graph.facebook.com/${version}`
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

export interface PageProfile {
  pageId: string
  name: string | null
  pictureUrl: string | null
}

/** The Page id a Page token was granted for, read from the token itself. */
export function pageIdFromDebug(info: Awaited<ReturnType<typeof debugUnifiedToken>>): string | null {
  const d = info.data
  if (d?.profile_id != null && /^\d{5,30}$/.test(String(d.profile_id))) return String(d.profile_id)
  for (const s of d?.granular_scopes ?? []) {
    if (!s.scope?.startsWith('pages_')) continue
    const id = (s.target_ids ?? []).map(String).find((x) => /^\d{5,30}$/.test(x))
    if (id) return id
  }
  return null
}

/**
 * The Page a Page access token belongs to. Also checks the token works.
 * Reading the Page's name and picture needs pages_read_engagement; when
 * the app doesn't have it, the Page id comes from the token itself and
 * the name and picture are left empty.
 */
export async function fetchPageProfile(token: string, fetchImpl: FetchLike = fetch): Promise<PageProfile> {
  try {
    const body = await call<{ id?: string; name?: string; picture?: { data?: { url?: string } } }>(
      `${fbApiBase()}/me?fields=id,name,picture`,
      { headers: auth(token) },
      fetchImpl
    )
    if (!body.id) throw new MetaApiError('Facebook did not return a Page', 502)
    return { pageId: body.id, name: body.name ?? null, pictureUrl: body.picture?.data?.url ?? null }
  } catch (err) {
    if (!(err instanceof MetaApiError) || err.code === 190) throw err
    let info
    try {
      info = await debugUnifiedToken(token, fetchImpl)
    } catch {
      throw err
    }
    if (info.data?.is_valid === false) throw new MetaApiError('This access token is not valid', 400, 190)
    const pageId = pageIdFromDebug(info)
    if (!pageId) throw err
    return { pageId, name: null, pictureUrl: null }
  }
}

/**
 * What was pasted may be a Page access, or a person's or system user's
 * access that manages Pages. For the latter we look up the Page's own
 * access, which for a system user never expires. `preferredPageId` is the
 * Page the workspace already uses, when several Pages come back.
 */
export async function resolvePageAccess(
  token: string,
  preferredPageId: string | null = null,
  fetchImpl: FetchLike = fetch
): Promise<{ token: string; fromUser: boolean }> {
  let body: { data?: { id?: string | number; name?: string; access_token?: string }[] }
  try {
    body = await call(`${fbApiBase()}/me/accounts?fields=id,name,access_token&limit=100`, { headers: auth(token) }, fetchImpl)
  } catch (err) {
    // A Page access has no "accounts"; anything but an expired access means it is one.
    if (err instanceof MetaApiError && err.code === 190) throw err
    return { token, fromUser: false }
  }
  const pages = (body.data ?? [])
    .map((p) => ({ id: String(p.id ?? ''), name: p.name ?? '', token: p.access_token ?? '' }))
    .filter((p) => /^\d{5,30}$/.test(p.id) && p.token)
  if (pages.length === 0) {
    throw new MetaApiError('This access manages no Facebook Page. Give it the Page (with full control) and try again, or paste a Page access.', 400)
  }
  const pick = pages.find((p) => p.id === preferredPageId) ?? (pages.length === 1 ? pages[0] : null)
  if (!pick) {
    const names = pages.map((p) => p.name || p.id).slice(0, 5).join(', ')
    throw new MetaApiError(`This access manages several Pages (${names}). Give it only the Page this workspace should use, or paste that Page's own access.`, 400)
  }
  return { token: pick.token, fromUser: true }
}

const MESSAGE_FIELDS = 'messages,messaging_postbacks,message_echoes'

/**
 * Ask Facebook to send this Page's Messenger events, comments on its posts
 * (feed) and lead form submissions (leadgen, roadmap #72) to our webhook.
 * Facebook replaces the whole list on each call, so every field is sent
 * together; when the Page's access lacks a permission we retry with fewer
 * fields, and messages always stay on.
 */
export async function subscribePage(
  token: string,
  pageId: string,
  fetchImpl: FetchLike = fetch
): Promise<{ feed: boolean; leadgen: boolean; leadgenError: string | null }> {
  const attempts: { fields: string; feed: boolean; leadgen: boolean }[] = [
    { fields: `${MESSAGE_FIELDS},feed,leadgen`, feed: true, leadgen: true },
    { fields: `${MESSAGE_FIELDS},leadgen`, feed: false, leadgen: true },
    { fields: `${MESSAGE_FIELDS},feed`, feed: true, leadgen: false },
    { fields: MESSAGE_FIELDS, feed: false, leadgen: false },
  ]
  let leadgenError: string | null = null
  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i]
    try {
      await call<{ success?: boolean }>(
        `${fbApiBase()}/${pageId}/subscribed_apps?subscribed_fields=${a.fields}`,
        { method: 'POST', headers: auth(token) },
        fetchImpl
      )
      return { feed: a.feed, leadgen: a.leadgen, leadgenError: a.leadgen ? null : leadgenError }
    } catch (err) {
      if (err instanceof MetaApiError && err.code === 190) throw err
      if (a.leadgen && !leadgenError) leadgenError = err instanceof Error ? err.message : String(err)
      if (i === attempts.length - 1) throw err
    }
  }
  throw new MetaApiError('Could not subscribe the Page', 502)
}

/** Apps subscribed to the Page's webhooks, and their fields (for diagnostics). */
export async function fetchPageSubscriptions(
  token: string,
  pageId: string,
  fetchImpl: FetchLike = fetch
): Promise<{ id: string; name: string | null; fields: string[] }[]> {
  const body = await call<{ data?: { id?: string; name?: string; subscribed_fields?: string[] }[] }>(
    `${fbApiBase()}/${pageId}/subscribed_apps`,
    { headers: auth(token) },
    fetchImpl
  )
  return (body.data ?? []).map((a) => ({ id: String(a.id ?? ''), name: a.name ?? null, fields: a.subscribed_fields ?? [] }))
}

export interface MessengerUser {
  name: string | null
  profilePic: string | null
}

/** Name and photo of someone who messaged the Page. Best effort. */
export async function fetchMessengerUser(token: string, psid: string, fetchImpl: FetchLike = fetch): Promise<MessengerUser | null> {
  if (!/^\d{5,30}$/.test(psid)) return null
  try {
    const body = await call<{ name?: string; first_name?: string; last_name?: string; profile_pic?: string }>(
      `${fbApiBase()}/${psid}?fields=first_name,last_name,profile_pic`,
      { headers: auth(token) },
      fetchImpl
    )
    const name = body.name ?? ([body.first_name, body.last_name].filter(Boolean).join(' ') || null)
    return { name, profilePic: body.profile_pic ?? null }
  } catch {
    return null
  }
}

export interface MessengerQuickReply {
  title: string
  payload: string
}

export type MessengerOutgoing =
  | { kind: 'text'; text: string; quickReplies?: MessengerQuickReply[] }
  | { kind: 'image' | 'video' | 'audio' | 'file'; url: string }

/** Messenger texts are limited to 2,000 characters. */
export const MESSENGER_TEXT_MAX = 2000

/** Send a message from the Page. Returns Messenger's message id. */
export async function sendMessengerMessage(
  token: string,
  psid: string,
  message: MessengerOutgoing,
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
      : { attachment: { type: message.kind, payload: { url: message.url, is_reusable: false } } }
  const body = await call<{ message_id?: string }>(
    `${fbApiBase()}/me/messages`,
    {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: payload }),
    },
    fetchImpl
  )
  if (!body.message_id) throw new MetaApiError('Messenger did not return a message id', 502)
  return body.message_id
}

/** Show "typing…" in the customer's Messenger chat. Best effort. */
export async function sendMessengerTyping(token: string, psid: string, fetchImpl: FetchLike = fetch): Promise<void> {
  try {
    await call<{ recipient_id?: string }>(
      `${fbApiBase()}/me/messages`,
      {
        method: 'POST',
        headers: { ...auth(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: { id: psid }, sender_action: 'typing_on' }),
      },
      fetchImpl
    )
  } catch {
    // Typing is cosmetic.
  }
}

/** Plain-words explanation for the common Messenger errors. */
export function explainMessengerError(err: unknown): string {
  if (!(err instanceof MetaApiError)) return 'Facebook could not be reached. Please try again.'
  const m = err.message.toLowerCase()
  if (err.code === 190) return `The Facebook Page connection has expired or was refused (${err.message}). Reconnect it in Settings → Messenger.`
  if (err.code === 10 || m.includes('outside of allowed window') || m.includes('24 hour')) {
    return 'Messenger only allows replies within 24 hours of the customer\u2019s last message.'
  }
  if (err.code === 551 || m.includes('isn\u2019t available') || m.includes("isn't available")) {
    return 'This person isn\u2019t available on Messenger right now.'
  }
  if (err.code === 200 || err.code === 3) return `Your Meta app isn\u2019t allowed to do this yet (${err.message}).`
  return err.message
}

const PAGE_PERMISSION_HINT: Record<'read' | 'manage', string> = {
  read: 'pages_read_engagement and pages_read_user_content',
  manage: 'pages_manage_engagement',
}

/**
 * Plain words for errors when reading Page posts or acting on comments
 * (not Messenger sends). Here Meta's code 10 / 200 means a missing
 * permission, not the 24-hour window.
 */
export function explainFbPageError(err: unknown, kind: 'read' | 'manage'): string {
  if (!(err instanceof MetaApiError)) return 'Facebook could not be reached. Please try again.'
  if (err.code === 190) return `The Facebook Page connection has expired or was refused (${err.message}). Reconnect it in Settings → Messenger.`
  const m = err.message.toLowerCase()
  const code = err.code ?? 0
  if (code === 10 || code === 3 || (code >= 200 && code < 300) || m.includes('permission')) {
    return `Your Meta app needs the ${PAGE_PERMISSION_HINT[kind]} permission${kind === 'read' ? 's' : ''} for this. Add ${kind === 'read' ? 'them' : 'it'} to the app, generate a new Page token and paste it in Settings → Messenger.`
  }
  return err.message
}
