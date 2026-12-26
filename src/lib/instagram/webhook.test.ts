import { describe, expect, it } from 'vitest'
import { fitsInstagramText, parseInstagramWebhook, previewText } from './webhook'

const ACCOUNT = '17841400000000001'
const CUSTOMER = '9876543210123456'

function delivery(messaging: unknown[]) {
  return { object: 'instagram', entry: [{ id: ACCOUNT, time: 1766745000000, messaging }] }
}

describe('parseInstagramWebhook', () => {
  it('reads an inbound text message', () => {
    const events = parseInstagramWebhook(
      delivery([
        {
          sender: { id: CUSTOMER },
          recipient: { id: ACCOUNT },
          timestamp: 1766745000123,
          message: { mid: 'aWdfZAG1', text: 'Price of the blue kurta?' },
        },
      ])
    )
    expect(events).toEqual([
      {
        accountIgId: ACCOUNT,
        customerId: CUSTOMER,
        isEcho: false,
        mid: 'aWdfZAG1',
        text: 'Price of the blue kurta?',
        attachments: [],
        replyToMid: null,
        quickReplyPayload: null,
        sentAt: new Date(1766745000123).toISOString(),
      },
    ])
  })

  it('treats echoes as ours and the recipient as the customer', () => {
    const [e] = parseInstagramWebhook(
      delivery([
        {
          sender: { id: ACCOUNT },
          recipient: { id: CUSTOMER },
          timestamp: 1766745001000,
          message: { mid: 'aWdfZAG2', text: '₹1,299', is_echo: true },
        },
      ])
    )
    expect(e.isEcho).toBe(true)
    expect(e.customerId).toBe(CUSTOMER)
  })

  it('maps attachments and replies', () => {
    const [e] = parseInstagramWebhook(
      delivery([
        {
          sender: { id: CUSTOMER },
          recipient: { id: ACCOUNT },
          timestamp: 1766745002,
          message: {
            mid: 'aWdfZAG3',
            attachments: [
              { type: 'image', payload: { url: 'https://lookaside.fbsbx.com/x.jpg' } },
              { type: 'file', payload: { url: 'https://lookaside.fbsbx.com/x.pdf' } },
              { type: 'something_new', payload: {} },
            ],
            reply_to: { mid: 'aWdfZAG2' },
          },
        },
      ])
    )
    expect(e.attachments).toEqual([
      { type: 'image', url: 'https://lookaside.fbsbx.com/x.jpg' },
      { type: 'document', url: 'https://lookaside.fbsbx.com/x.pdf' },
    ])
    expect(e.replyToMid).toBe('aWdfZAG2')
    expect(e.sentAt).toBe(new Date(1766745002 * 1000).toISOString())
    expect(previewText(e)).toBe('[image]')
  })

  it('skips deleted, unsupported, empty, read and reaction events and other objects', () => {
    expect(
      parseInstagramWebhook(
        delivery([
          { sender: { id: CUSTOMER }, recipient: { id: ACCOUNT }, message: { mid: 'a', is_deleted: true } },
          { sender: { id: CUSTOMER }, recipient: { id: ACCOUNT }, message: { mid: 'b', is_unsupported: true } },
          { sender: { id: CUSTOMER }, recipient: { id: ACCOUNT }, message: { mid: 'c' } },
          { sender: { id: CUSTOMER }, recipient: { id: ACCOUNT }, read: { mid: 'd' } },
          { sender: { id: CUSTOMER }, recipient: { id: ACCOUNT }, reaction: { mid: 'e', action: 'react' } },
          { recipient: { id: ACCOUNT }, message: { mid: 'f', text: 'no sender' } },
        ])
      )
    ).toEqual([])
    expect(parseInstagramWebhook({ object: 'whatsapp_business_account', entry: [] })).toEqual([])
    expect(parseInstagramWebhook(null)).toEqual([])
  })
})

it('reads a tapped quick reply', () => {
  const [e] = parseInstagramWebhook(
    delivery([
      {
        sender: { id: CUSTOMER },
        recipient: { id: ACCOUNT },
        timestamp: 1766745003000,
        message: { mid: 'aWdfZAG4', text: 'Book a visit', quick_reply: { payload: 'btn_visit' } },
      },
    ])
  )
  expect(e.quickReplyPayload).toBe('btn_visit')
  expect(e.text).toBe('Book a visit')
})

describe('fitsInstagramText', () => {
  it('counts bytes, not characters', () => {
    expect(fitsInstagramText('a'.repeat(1000))).toBe(true)
    expect(fitsInstagramText('a'.repeat(1001))).toBe(false)
    // Devanagari letters are 3 bytes each in UTF-8.
    expect(fitsInstagramText('क'.repeat(333))).toBe(true)
    expect(fitsInstagramText('क'.repeat(334))).toBe(false)
  })
})
