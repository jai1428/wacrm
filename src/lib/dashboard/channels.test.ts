import { describe, expect, it } from 'vitest'
import { replyRate, showsChannelSplit, toChannelRows } from './channels'

describe('toChannelRows', () => {
  it('maps RPC rows, drops unknown channels and sorts busiest first', () => {
    const rows = toChannelRows([
      { channel: 'messenger', chats: 1, new_chats: 1, messages_in: 4, messages_out: 3, waiting_turns: 3, answered_turns: 3, median_reply_seconds: 102.4 },
      { channel: 'whatsapp', chats: '5', new_chats: 2, messages_in: 8, messages_out: 5, waiting_turns: 4, answered_turns: 2, median_reply_seconds: null },
      { channel: 'sms', chats: 9 },
    ])
    expect(rows.map((r) => r.channel)).toEqual(['whatsapp', 'messenger'])
    expect(rows[0].chats).toBe(5)
    expect(rows[0].medianReplyMinutes).toBeNull()
    expect(rows[1].medianReplyMinutes).toBeCloseTo(1.7067, 3)
  })
  it('handles bad input', () => {
    expect(toChannelRows(null)).toEqual([])
    expect(toChannelRows([{ channel: 'instagram', chats: -2 }])[0].chats).toBe(0)
  })
})

describe('replyRate and showsChannelSplit', () => {
  it('computes the reply share and hides the card for one channel', () => {
    const rows = toChannelRows([
      { channel: 'whatsapp', chats: 3, waiting_turns: 4, answered_turns: 3 },
      { channel: 'instagram', chats: 0, new_chats: 0, waiting_turns: 0 },
    ])
    expect(replyRate(rows[0])).toBe(0.75)
    expect(replyRate(rows[1])).toBeNull()
    expect(showsChannelSplit(rows)).toBe(false)
    expect(showsChannelSplit(toChannelRows([{ channel: 'whatsapp', chats: 1 }, { channel: 'messenger', new_chats: 1 }]))).toBe(true)
  })
})
