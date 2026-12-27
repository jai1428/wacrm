// Facebook Messenger channel, part 3: calls for comments on the Page's
// Facebook posts. Replies and hiding need pages_manage_engagement; the
// private reply is a Messenger message (pages_messaging).

import { call, type FetchLike } from '@/lib/instagram/api'
import { fbApiBase } from './api'

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

/** Facebook post ids are "<page id>_<post id>"; comment ids look the same. */
export const FB_OBJECT_ID = /^\d{5,30}(_\d{5,30})?$/

/** Reply publicly under a comment. Returns the reply's comment id. */
export async function replyToFbComment(token: string, commentId: string, message: string, fetchImpl: FetchLike = fetch): Promise<string> {
  const body = await call<{ id?: string }>(
    `${fbApiBase()}/${encodeURIComponent(commentId)}/comments`,
    {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    },
    fetchImpl
  )
  return body.id ?? ''
}

/**
 * The one private reply Facebook allows per comment, within 7 days: a
 * Messenger message to the commenter. Returns their Page-scoped id and
 * the message id.
 */
export async function sendFbPrivateReply(
  token: string,
  commentId: string,
  text: string,
  fetchImpl: FetchLike = fetch
): Promise<{ recipientId: string | null; messageId: string }> {
  const body = await call<{ recipient_id?: string; message_id?: string }>(
    `${fbApiBase()}/me/messages`,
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
export async function setFbCommentHidden(token: string, commentId: string, hide: boolean, fetchImpl: FetchLike = fetch): Promise<void> {
  await call<{ success?: boolean }>(
    `${fbApiBase()}/${encodeURIComponent(commentId)}`,
    {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_hidden: hide }),
    },
    fetchImpl
  )
}

export interface FbPost {
  id: string
  permalink: string | null
  message: string | null
  thumbUrl: string | null
  createdAt: string | null
  /** Filled by listPagePosts. */
  reactions?: number | null
  comments?: number | null
  shares?: number | null
}

type RawPost = {
  id?: string
  permalink_url?: string
  message?: string
  story?: string
  full_picture?: string
  created_time?: string
  shares?: { count?: number }
  reactions?: { summary?: { total_count?: number } }
  comments?: { summary?: { total_count?: number } }
}

function toPost(p: RawPost): FbPost | null {
  if (!p.id) return null
  const text = p.message ?? p.story ?? null
  return {
    id: String(p.id),
    permalink: p.permalink_url ?? null,
    message: text ? text.slice(0, 300) : null,
    thumbUrl: p.full_picture ?? null,
    createdAt: p.created_time ?? null,
    reactions: p.reactions?.summary?.total_count ?? null,
    comments: p.comments?.summary?.total_count ?? null,
    shares: p.shares?.count ?? (p.reactions ? 0 : null),
  }
}

/** One post. Best effort. */
export async function fetchFbPost(token: string, postId: string, fetchImpl: FetchLike = fetch): Promise<FbPost | null> {
  if (!FB_OBJECT_ID.test(postId)) return null
  try {
    return toPost(
      await call<RawPost>(`${fbApiBase()}/${postId}?fields=id,permalink_url,message,story,full_picture,created_time`, { headers: auth(token) }, fetchImpl)
    )
  } catch {
    return null
  }
}

/** The Page's latest posts, with reaction, comment and share counts. */
export async function listPagePosts(token: string, pageId: string, limit = 24, fetchImpl: FetchLike = fetch): Promise<FbPost[]> {
  const fields =
    'id,permalink_url,message,story,full_picture,created_time,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)'
  const body = await call<{ data?: RawPost[] }>(
    `${fbApiBase()}/${pageId}/posts?fields=${encodeURIComponent(fields)}&limit=${Math.min(Math.max(limit, 1), 50)}`,
    { headers: auth(token) },
    fetchImpl
  )
  return (body.data ?? []).map(toPost).filter((p): p is FbPost => p !== null)
}
