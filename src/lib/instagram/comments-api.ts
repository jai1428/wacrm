// Instagram channel (roadmap #35, phase 3): comment calls to the
// Instagram API with Instagram Login.

import { call, igBase, igMe, type FetchLike } from './api'

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

/** Reply publicly under a comment. Returns the reply's comment id. */
export async function replyToComment(token: string, commentId: string, message: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const body = await call<{ id?: string }>(
    `${igBase(token)}/${encodeURIComponent(commentId)}/replies?message=${encodeURIComponent(message)}`,
    { method: 'POST', headers: auth(token) },
    fetchImpl
  )
  return body.id ?? ''
}

/**
 * Send the one private reply (a DM) Instagram allows per comment, within
 * 7 days of the comment. Returns the commenter's Instagram-scoped id and
 * the message id.
 */
export async function sendPrivateReply(
  token: string,
  commentId: string,
  text: string,
  fetchImpl: FetchLike = fetch
): Promise<{ recipientId: string | null; messageId: string }> {
  const body = await call<{ recipient_id?: string; message_id?: string }>(
    `${igBase(token)}/${igMe(token)}/messages`,
    {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { comment_id: commentId }, message: { text } }),
    },
    fetchImpl
  )
  return { recipientId: body.recipient_id ?? null, messageId: body.message_id ?? '' }
}

/** Hide or show a comment on the post. */
export async function setCommentHidden(token: string, commentId: string, hide: boolean, fetchImpl: FetchLike = fetch): Promise<void> {
  await call<{ success?: boolean }>(
    `${igBase(token)}/${encodeURIComponent(commentId)}?hide=${hide ? 'true' : 'false'}`,
    { method: 'POST', headers: auth(token) },
    fetchImpl
  )
}

export interface IgMedia {
  id: string
  permalink: string | null
  mediaType: string | null
  caption: string | null
  thumbUrl: string | null
  timestamp: string | null
}

type RawMedia = {
  id?: string
  permalink?: string
  media_type?: string
  caption?: string
  thumbnail_url?: string
  media_url?: string
  timestamp?: string
}

const MEDIA_FIELDS = 'id,permalink,media_type,caption,thumbnail_url,media_url,timestamp'

function toMedia(m: RawMedia): IgMedia | null {
  if (!m.id) return null
  return {
    id: String(m.id),
    permalink: m.permalink ?? null,
    mediaType: m.media_type ?? null,
    caption: m.caption ? m.caption.slice(0, 300) : null,
    // Videos have a thumbnail; photos only a media_url.
    thumbUrl: m.thumbnail_url ?? (m.media_type === 'VIDEO' ? null : (m.media_url ?? null)),
    timestamp: m.timestamp ?? null,
  }
}

/** One post or reel. Best effort. */
export async function fetchMedia(token: string, mediaId: string, fetchImpl: FetchLike = fetch): Promise<IgMedia | null> {
  if (!/^\d{5,30}$/.test(mediaId)) return null
  try {
    return toMedia(await call<RawMedia>(`${igBase(token)}/${mediaId}?fields=${MEDIA_FIELDS}`, { headers: auth(token) }, fetchImpl))
  } catch {
    return null
  }
}

/** The account's latest posts and reels, for choosing a post in a rule. */
export async function listRecentMedia(token: string, limit = 24, fetchImpl: FetchLike = fetch): Promise<IgMedia[]> {
  const body = await call<{ data?: RawMedia[] }>(
    `${igBase(token)}/${igMe(token)}/media?fields=${MEDIA_FIELDS}&limit=${Math.min(Math.max(limit, 1), 50)}`,
    { headers: auth(token) },
    fetchImpl
  )
  return (body.data ?? []).map(toMedia).filter((m): m is IgMedia => m !== null)
}

/** Private replies are allowed for 7 days after the comment. */
export function privateReplyOpen(createdAt: string, now = Date.now()): boolean {
  return now - new Date(createdAt).getTime() < 7 * 86_400_000
}
