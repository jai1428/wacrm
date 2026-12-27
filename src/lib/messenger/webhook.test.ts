import { describe, expect, it } from 'vitest'
import { messengerPreview, parseMessengerWebhook } from './webhook'

const PAGE = '1122334455'

describe('parseMessengerWebhook', () => {
  it('reads customer messages, echoes and attachments', () => {
    const events = parseMessengerWebhook({
      object: 'page',
      entry: [
        {
          id: PAGE,
          time: 1700000000000,
          messaging: [
            { sender: { id: '987654321' }, recipient: { id: PAGE }, timestamp: 1700000000000, message: { mid: 'm1', text: 'Hi' } },
            {
              sender: { id: PAGE },
              recipient: { id: '987654321' },
              timestamp: 1700000001000,
              message: { mid: 'm2', text: 'Hello!', is_echo: true },
            },
            {
              sender: { id: '987654321' },
              recipient: { id: PAGE },
              timestamp: 1700000002000,
              message: { mid: 'm3', attachments: [{ type: 'image', payload: { url: 'https://x/y.jpg' } }] },
            },
          ],
        },
      ],
    })
    expect(events).toHaveLength(3)
    expect(events[0]).toMatchObject({ pageId: PAGE, customerId: '987654321', isEcho: false, text: 'Hi' })
    expect(events[1]).toMatchObject({ customerId: '987654321', isEcho: true })
    expect(events[2].attachments[0]).toEqual({ type: 'image', url: 'https://x/y.jpg' })
    expect(messengerPreview(events[2])).toBe('[image]')
  })

  it('turns a tapped button into a customer message and ignores other objects', () => {
    const events = parseMessengerWebhook({
      object: 'page',
      entry: [
        {
          id: PAGE,
          messaging: [
            { sender: { id: '555666777' }, recipient: { id: PAGE }, timestamp: 1700000000000, postback: { title: 'Pricing', payload: 'btn_1' } },
          ],
        },
      ],
    })
    expect(events[0]).toMatchObject({ text: 'Pricing', quickReplyPayload: 'btn_1', isEcho: false })
    expect(parseMessengerWebhook({ object: 'instagram', entry: [] })).toEqual([])
  })
})

describe('parseMessengerWebhook standby', () => {
  it('reads standby deliveries like messaging', () => {
    const events = parseMessengerWebhook({
      object: 'page',
      entry: [
        {
          id: '769526139583285',
          time: 1,
          standby: [{ sender: { id: '111111' }, recipient: { id: '769526139583285' }, timestamp: 1700000000000, message: { mid: 'm1', text: 'Hi' } }],
        },
      ],
    })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ customerId: '111111', text: 'Hi', isEcho: false })
  })
})
