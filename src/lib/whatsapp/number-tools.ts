// Number tools (roadmap #39): block list, business username and the
// number's profile (display name, quality, blue tick) for the connected
// WhatsApp number. Server only.
//
// Docs:
//   Block users      https://developers.facebook.com/documentation/business-messaging/whatsapp/block-users/
//   Usernames        https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids/
//   Blue tick (OBA)  https://developers.facebook.com/documentation/business-messaging/whatsapp/official-business-accounts/

import { metaApiBase } from './meta-version'
import { BRAND } from '@/lib/brand'

export interface NumberConn {
  phoneNumberId: string
  token: string
}

type FetchLike = typeof fetch

export class NumberToolsError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null = null,
    readonly details: string | null = null
  ) {
    super(message)
    this.name = 'NumberToolsError'
  }
}

async function graph<T>(conn: NumberConn, path: string, init: RequestInit = {}, fetchImpl: FetchLike = fetch): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(`${metaApiBase()}/${conn.phoneNumberId}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      cache: 'no-store',
    })
  } catch {
    throw new NumberToolsError('WhatsApp could not be reached', 502)
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number; error_data?: { details?: string } }
  } & T
  if (!res.ok || body.error) {
    const e = body.error ?? {}
    throw new NumberToolsError(e.message ?? `WhatsApp answered ${res.status}`, res.status, typeof e.code === 'number' ? e.code : null, e.error_data?.details ?? null)
  }
  return body as T
}

// ------------------------------------------------------------
// Block list
// ------------------------------------------------------------

/** Who to block: a phone number in international format, or a business-scoped user id. */
export interface BlockTarget {
  phone?: string | null
  userId?: string | null
}

export function blockEntry(target: BlockTarget): { user: string } | { user_id: string } | null {
  const phone = (target.phone ?? '').replace(/[^\d]/g, '')
  if (phone.length >= 7) return { user: phone }
  const userId = (target.userId ?? '').trim()
  // Parent BSUIDs ("XX.ENT.…") can't be blocked.
  if (userId && !/\.ENT\./.test(userId)) return { user_id: userId }
  return null
}

interface BlockResult {
  block_users?: {
    added_users?: { input?: string; wa_id?: string; user_id?: string }[]
    removed_users?: { input?: string; wa_id?: string; user_id?: string }[]
    failed_users?: { input?: string; errors?: { message?: string; code?: number; error_data?: { details?: string } }[] }[]
  }
}

async function changeBlock(conn: NumberConn, target: BlockTarget, method: 'POST' | 'DELETE', fetchImpl?: FetchLike): Promise<void> {
  const entry = blockEntry(target)
  if (!entry) throw new NumberToolsError('This contact has no WhatsApp number to block', 400)
  const body = await graph<BlockResult>(
    conn,
    '/block_users',
    { method, body: JSON.stringify({ messaging_product: 'whatsapp', block_users: [entry] }) },
    fetchImpl
  )
  const failed = body.block_users?.failed_users?.[0]
  if (failed) {
    const e = failed.errors?.[0]
    throw new NumberToolsError(e?.message ?? 'WhatsApp refused the change', 400, e?.code ?? null, e?.error_data?.details ?? null)
  }
}

export const blockWaUser = (conn: NumberConn, target: BlockTarget, fetchImpl?: FetchLike) => changeBlock(conn, target, 'POST', fetchImpl)
export const unblockWaUser = (conn: NumberConn, target: BlockTarget, fetchImpl?: FetchLike) => changeBlock(conn, target, 'DELETE', fetchImpl)

export interface BlockedUser {
  phone: string | null
  userId: string | null
}

/** Everyone blocked on the number, following Meta's pages (capped). */
export async function listBlockedWaUsers(conn: NumberConn, max = 1000, fetchImpl?: FetchLike): Promise<BlockedUser[]> {
  const out: BlockedUser[] = []
  let after: string | null = null
  for (let page = 0; page < 20 && out.length < max; page++) {
    const q = `/block_users?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`
    const body: { data?: { wa_id?: string; user_id?: string }[]; paging?: { cursors?: { after?: string }; next?: string } } = await graph(
      conn,
      q,
      {},
      fetchImpl
    )
    for (const u of body.data ?? []) out.push({ phone: u.wa_id ?? null, userId: u.user_id ?? null })
    after = body.paging?.next ? body.paging.cursors?.after ?? null : null
    if (!after) break
  }
  return out.slice(0, max)
}

// ------------------------------------------------------------
// Number profile and username
// ------------------------------------------------------------

export interface NumberProfile {
  displayPhoneNumber: string | null
  verifiedName: string | null
  /** APPROVED, PENDING_REVIEW, DECLINED, EXPIRED, NONE… */
  nameStatus: string | null
  quality: string | null
  /** NOT_STARTED, PENDING, APPROVED, REJECTED… null when Meta doesn't say. */
  obaStatus: string | null
  username: string | null
  /** approved or reserved. */
  usernameStatus: string | null
}

export async function getNumberProfile(conn: NumberConn, fetchImpl?: FetchLike): Promise<NumberProfile> {
  const info = await graph<{
    display_phone_number?: string
    verified_name?: string
    name_status?: string
    quality_rating?: string
    official_business_account?: { oba_status?: string }
  }>(conn, '?fields=display_phone_number,verified_name,name_status,quality_rating,official_business_account', {}, fetchImpl)
  let username: string | null = null
  let usernameStatus: string | null = null
  try {
    const u = await graph<{ username?: string; status?: string }>(conn, '/username', {}, fetchImpl)
    username = u.username ?? null
    usernameStatus = u.status ?? null
  } catch {
    // Usernames aren't available for every number yet.
  }
  return {
    displayPhoneNumber: info.display_phone_number ?? null,
    verifiedName: info.verified_name ?? null,
    nameStatus: info.name_status ?? null,
    quality: info.quality_rating ?? null,
    obaStatus: info.official_business_account?.oba_status ?? null,
    username,
    usernameStatus,
  }
}

/** Usernames Meta reserved for this business (usually its Facebook or Instagram name). */
export async function getUsernameSuggestions(conn: NumberConn, fetchImpl?: FetchLike): Promise<string[]> {
  const body = await graph<{ data?: { username_suggestions?: string[] }[] }>(conn, '/username_suggestions', {}, fetchImpl)
  const all = (body.data ?? []).flatMap((d) => d.username_suggestions ?? [])
  return [...new Set(all.filter((s) => typeof s === 'string' && s))].slice(0, 10)
}

/** 3–35 characters; letters, digits, "." and "_"; at least one letter; no leading, trailing or double periods. */
export function validUsername(raw: string): string | null {
  const u = raw.trim().replace(/^@/, '').toLowerCase()
  if (u.length < 3 || u.length > 35) return null
  if (!/^[a-z0-9._]+$/.test(u) || !/[a-z]/.test(u)) return null
  if (u.startsWith('.') || u.endsWith('.') || u.includes('..')) return null
  return u
}

export async function setUsername(conn: NumberConn, username: string, fetchImpl?: FetchLike): Promise<{ username: string; status: string | null }> {
  const u = validUsername(username)
  if (!u) throw new NumberToolsError('invalid_username', 400)
  const body = await graph<{ status?: string }>(conn, '/username', { method: 'POST', body: JSON.stringify({ username: u }) }, fetchImpl)
  return { username: u, status: body.status ?? null }
}

export async function deleteUsername(conn: NumberConn, fetchImpl?: FetchLike): Promise<void> {
  await graph<{ success?: boolean }>(conn, '/username', { method: 'DELETE' }, fetchImpl)
}

/** Plain words for the errors people will actually hit. */
export function explainNumberError(err: unknown): string {
  if (!(err instanceof NumberToolsError)) return 'WhatsApp could not be reached. Please try again.'
  const text = `${err.message} ${err.details ?? ''}`.toLowerCase()
  if (err.code === 190) return 'Your WhatsApp connection has expired. Reconnect it in Settings \u2192 WhatsApp.'
  if (text.includes('24 hours') || text.includes('24-hour') || err.code === 139101) {
    return `WhatsApp only lets you block someone who messaged you in the last 24 hours. They’re marked as blocked in ${BRAND.name} and left out of broadcasts; block them on WhatsApp after their next message.`
  }
  if (err.code === 147005) return 'This username belongs to another WhatsApp number. Pick a different one, or move it in WhatsApp Manager.'
  if (err.message === 'invalid_username') return 'Use 3\u201335 letters, numbers, "." or "_", with at least one letter and no "." at the start or end.'
  if (err.code === 200 || err.code === 10 || err.code === 3) return `Your Meta app isn\u2019t allowed to do this yet (${err.message}).`
  return err.details || err.message
}
