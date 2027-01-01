import { describe, expect, it } from 'vitest'

import { fillFbReply, parseFbFeedComments } from './feed'
import { parseRuleInput } from '@/lib/instagram/rules'

const change = (value: Record<string, unknown>) => ({
  object: 'page',
  entry: [{ id: '769526139583285', time: 1, changes: [{ field: 'feed', value }] }],
})

describe('parseFbFeedComments', () => {
  it('keeps new comments by other people', () => {
    const events = parseFbFeedComments(
      change({
        item: 'comment',
        verb: 'add',
        comment_id: '769526139583285_111_222',
        post_id: '769526139583285_122100000001',
        parent_id: '769526139583285_122100000001',
        from: { id: '999', name: 'Asha Rao' },
        message: 'Price?',
        created_time: 1766800000,
      })
    )
    expect(events).toEqual([
      {
        pageId: '769526139583285',
        commentId: '769526139583285_111_222',
        parentId: null,
        postId: '769526139583285_122100000001',
        fromId: '999',
        fromName: 'Asha Rao',
        text: 'Price?',
        sentAt: new Date(1766800000 * 1000).toISOString(),
      },
    ])
  })

  it('marks replies in a thread and skips the Page, edits and likes', () => {
    const reply = parseFbFeedComments(
      change({ item: 'comment', verb: 'add', comment_id: 'c2', post_id: 'p1', parent_id: 'c1', from: { id: '5' }, message: 'me too' })
    )
    expect(reply[0]?.parentId).toBe('c1')
    expect(parseFbFeedComments(change({ item: 'comment', verb: 'add', comment_id: 'c3', from: { id: '769526139583285' } }))).toEqual([])
    expect(parseFbFeedComments(change({ item: 'comment', verb: 'edited', comment_id: 'c4', from: { id: '5' } }))).toEqual([])
    expect(parseFbFeedComments(change({ item: 'reaction', verb: 'add', from: { id: '5' } }))).toEqual([])
  })
})

describe('fillFbReply', () => {
  it('uses the first name, or drops the placeholder', () => {
    expect(fillFbReply('Hi {username}, sent you the price!', 'Asha Rao')).toBe('Hi Asha, sent you the price!')
    expect(fillFbReply('Hi {username}, thanks', null)).toBe('Hi, thanks')
  })
})

describe('parseRuleInput for Facebook', () => {
  it('accepts Facebook post ids', () => {
    const r = parseRuleInput({ channel: 'facebook', name: 'Price', public_reply: 'Sent!', media_id: '769526139583285_122100000001' })
    expect(r).toMatchObject({ ok: true, value: { channel: 'facebook', media_id: '769526139583285_122100000001' } })
    const ig = parseRuleInput({ name: 'Price', public_reply: 'Sent!', media_id: '769526139583285_122100000001' })
    expect(ig).toMatchObject({ ok: true, value: { channel: 'instagram', media_id: null } })
  })
})

describe('replyParent', () => {
  it('treats the post or a photo of the same owner as top level', async () => {
    const { replyParent } = await import('./feed')
    expect(replyParent(null, '111_222')).toBeNull()
    expect(replyParent('111_222', '111_222')).toBeNull()
    expect(replyParent('111_333', '111_222')).toBeNull()
  })
  it('uses the comment id: a reply sits on the same object as its parent', async () => {
    const { replyParent } = await import('./feed')
    // Top-level comment on a photo post: the parent is the photo, not a comment.
    expect(
      replyParent('40827466880229806_122131249233045986', '769526139583285_122131248867045986', '122131248867045986_1183026521254186'),
    ).toBeNull()
    // A real reply: parent comment and reply both on object 122131248867045986.
    expect(
      replyParent('122131248867045986_555', '769526139583285_122131248867045986', '122131248867045986_1183026521254186'),
    ).toBe('122131248867045986_555')
    expect(replyParent('769526139583285_122131248867045986', '769526139583285_122131248867045986', '122131248867045986_1')).toBeNull()
  })
  it('keeps a comment parent as a reply', async () => {
    const { replyParent } = await import('./feed')
    expect(replyParent('222_999', '111_222')).toBe('222_999')
    expect(replyParent('333_999', '111_222')).toBe('333_999')
    expect(replyParent('999', null)).toBe('999')
  })
})
