import { describe, expect, it } from 'vitest'
import { storagePathsFor } from './media-paths'

const A = '11111111-1111-1111-1111-111111111111'

describe('storagePathsFor', () => {
  it('keeps only this workspace’s files, grouped by bucket', () => {
    const out = storagePathsFor(
      [
        `/api/media/chat-media/account-${A}/1-photo.jpg`,
        `/api/media/chat-media/account-${A}/1-photo.jpg`,
        `/api/media/chat-media/account-22222222-2222-2222-2222-222222222222/x.jpg`,
        `/api/media/chat-media/account-${A}/../../evil`,
        `/api/whatsapp/media/123`,
        `/api/media/flow-media/account-${A}/a%20b.pdf`,
      ],
      A,
    )
    expect(Object.fromEntries(out)).toEqual({
      'chat-media': [`account-${A}/1-photo.jpg`],
      'flow-media': [`account-${A}/a b.pdf`],
    })
  })
})
