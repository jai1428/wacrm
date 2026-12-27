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
        parentId: parent && parent !== postId ? parent : null,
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
