// Facebook Messenger channel, part 3: comments on the Page's posts arrive
// in the Page webhook as "feed" changes. Only new comments by other
// people are kept; the Page's own replies, likes and edits are skipped.

export interface FbCommentEvent {
  pageId: string
  commentId: string
  /** The comment it answers, when it is a reply in a thread. */
  parentId: string | null
  postId: string | null
  fromId: string
  fromName: string | null
  text: string
  sentAt: string
}

type Raw = Record<string, unknown>
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null)

/**
 * The parent comment of a reply, or null for a top-level comment. A
 * top-level comment's parent is the post itself, or for photo posts the
 * photo, whose id starts with the same owner id as the post id
 * ("{owner}_{object}"). A reply's parent is a comment, whose id starts
 * with the post's object id instead.
 */
export function replyParent(parent: string | null, postId: string | null, commentId?: string | null): string | null {
  if (!parent || parent === postId) return null
  const owner = (id: string) => (id.includes('_') ? id.split('_')[0] : null)
  // A reply's parent is a comment on the same object as the reply itself
  // ("objectId_commentId" for both). On photo posts Facebook sends the
  // photo ("photoOwner_postObject") as the parent of a top-level comment,
  // which matches neither the post nor the comment (seen 1 Jan 2027).
  if (commentId && owner(commentId) && owner(parent)) return owner(parent) === owner(commentId) ? parent : null
  if (postId && owner(parent) && owner(parent) === owner(postId)) return null
  return parent
}

export function parseFbFeedComments(body: unknown): FbCommentEvent[] {
  if (!body || typeof body !== 'object') return []
  const b = body as Raw
  if (b.object !== 'page' || !Array.isArray(b.entry)) return []
  const out: FbCommentEvent[] = []
  for (const entry of b.entry as Raw[]) {
    const pageId = str(entry?.id)
    if (!pageId || !Array.isArray(entry.changes)) continue
    for (const change of entry.changes as Raw[]) {
      if (change?.field !== 'feed' || !change.value || typeof change.value !== 'object') continue
      const v = change.value as Raw
      if (v.item !== 'comment' || v.verb !== 'add') continue
      const from = (v.from && typeof v.from === 'object' ? v.from : {}) as Raw
      const fromId = str(from.id)
      const commentId = str(v.comment_id)
      if (!fromId || !commentId || fromId === pageId) continue
      const postId = str(v.post_id)
      const parent = str(v.parent_id)
      const created = typeof v.created_time === 'number' ? new Date(v.created_time * 1000) : new Date(String(v.created_time ?? ''))
      out.push({
        pageId,
        commentId,
        parentId: replyParent(parent, postId, commentId),
        postId,
        fromId,
        fromName: str(from.name),
        text: (str(v.message) ?? '').slice(0, 8000),
        sentAt: Number.isNaN(created.getTime()) ? new Date().toISOString() : created.toISOString(),
      })
    }
  }
  return out
}

/** Fill {username} with the commenter's first name (Facebook has no @handles in replies). */
export function fillFbReply(template: string, name: string | null): string {
  const first = name?.trim().split(/\s+/)[0] ?? ''
  if (first) return template.replace(/\{username\}/g, first).trim()
  return template.replace(/\s*\{username\}/g, '').replace(/[ \t]{2,}/g, ' ').trim()
}
