import { describe, expect, it } from 'vitest'
import { endedStatus, formatCallDuration, parseCallsChange } from './webhook'

const meta = { display_phone_number: '919800000000', phone_number_id: '1234567890' }

describe('parseCallsChange', () => {
  it('reads an incoming call with its offer', () => {
    const [ev] = parseCallsChange({
      messaging_product: 'whatsapp',
      metadata: meta,
      contacts: [{ profile: { name: 'Priya' }, wa_id: '919811111111' }],
      calls: [
        {
          id: 'wacid.ABC',
          to: '919800000000',
          from: '919811111111',
          event: 'connect',
          timestamp: '1766745000',
          direction: 'USER_INITIATED',
          session: { sdp_type: 'offer', sdp: 'v=0...' },
        },
      ],
    })
    expect(ev).toEqual({
      kind: 'connect',
      callId: 'wacid.ABC',
      phoneNumberId: '1234567890',
      direction: 'inbound',
      customerNumber: '919811111111',
      customerName: 'Priya',
      sdpType: 'offer',
      sdp: 'v=0...',
      at: new Date(1766745000 * 1000).toISOString(),
    })
  })

  it('reads an outgoing call answer, statuses and the end of a call', () => {
    const events = parseCallsChange({
      metadata: meta,
      calls: [
        { id: 'wacid.OUT', from: '919800000000', to: '919822222222', event: 'connect', direction: 'BUSINESS_INITIATED', timestamp: 1766745000, session: { sdp_type: 'answer', sdp: 'v=0 answer' } },
        { id: 'wacid.OUT', event: 'terminate', direction: 'BUSINESS_INITIATED', status: 'COMPLETED', start_time: '1766745010', end_time: '1766745075', duration: 65, timestamp: 1766745075 },
      ],
      statuses: [
        { id: 'wacid.OUT', type: 'call', status: 'RINGING', timestamp: '1766745001', recipient_id: '919822222222' },
        { id: 'wamid.x', type: 'message', status: 'read' },
      ],
    })
    expect(events.map((e) => e.kind)).toEqual(['connect', 'terminate', 'status'])
    expect(events[0]).toMatchObject({ direction: 'outbound', customerNumber: '919822222222', sdpType: 'answer' })
    expect(events[1]).toMatchObject({ failed: false, durationSec: 65, startedAt: new Date(1766745010 * 1000).toISOString() })
    expect(events[2]).toMatchObject({ status: 'ringing' })
  })
})

describe('endedStatus', () => {
  it('names finished calls', () => {
    expect(endedStatus('in_progress', { failed: false, startedAt: '2026-12-27T00:00:00Z', durationSec: 40 }, 'inbound')).toBe('completed')
    expect(endedStatus('ringing', { failed: false, startedAt: null, durationSec: null }, 'inbound')).toBe('missed')
    expect(endedStatus('rejected', { failed: false, startedAt: null, durationSec: null }, 'outbound')).toBe('rejected')
    expect(endedStatus('ringing', { failed: true, startedAt: null, durationSec: null }, 'outbound')).toBe('failed')
  })

  it('formats durations', () => {
    expect(formatCallDuration(65)).toBe('1:05')
    expect(formatCallDuration(3723)).toBe('1:02:03')
    expect(formatCallDuration(null)).toBe('0:00')
  })
})

describe('disabledHours', () => {
  it('never sends an empty week to Meta', async () => {
    const { disabledHours } = await import('./meta')
    const off = disabledHours({ enabled: true, showCallButton: true, askAfterCalls: false, hours: { enabled: false, timezone: 'Asia/Kolkata', days: [] } })
    expect(off.status).toBe('DISABLED')
    expect(off.weekly_operating_hours).toHaveLength(7)
    const kept = disabledHours({ enabled: true, showCallButton: true, askAfterCalls: false, hours: { enabled: false, timezone: 'Asia/Kolkata', days: [{ day: 'MONDAY', open: '0900', close: '1800' }] } })
    expect(kept.weekly_operating_hours).toEqual([{ day_of_week: 'MONDAY', open_time: '0900', close_time: '1800' }])
  })
})
