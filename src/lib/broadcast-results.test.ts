import { describe, expect, it } from 'vitest'
import type { BroadcastRecipient } from '@/types'
import { classifyFailure, failureCode, retargetRows, summariseResults } from './broadcast-results'

function rec(status: string, extra: Partial<BroadcastRecipient> = {}, phone = '919800000001'): BroadcastRecipient {
  return {
    id: Math.random().toString(36),
    status,
    error_message: null,
    contact: { phone, name: 'A' },
    ...extra,
  } as unknown as BroadcastRecipient
}

describe('failureCode', () => {
  it('reads the stored code', () => {
    expect(failureCode('[131026] Message undeliverable')).toBe(131026)
    expect(failureCode('(#131049) not delivered')).toBe(131049)
    expect(failureCode('Unknown error')).toBeNull()
    expect(failureCode(null)).toBeNull()
  })
})

describe('classifyFailure', () => {
  it('groups Meta codes', () => {
    expect(classifyFailure('[131026] Message undeliverable')).toBe('not_on_whatsapp')
    expect(classifyFailure('[131049] healthy ecosystem')).toBe('frequency_limit')
    expect(classifyFailure('[131050] stopped marketing')).toBe('opted_out')
    expect(classifyFailure('[131048] Spam rate limit hit')).toBe('rate_limit')
    expect(classifyFailure('[130429] Rate limit hit')).toBe('rate_limit')
    expect(classifyFailure('[132001] Template does not exist')).toBe('template')
    expect(classifyFailure('[131042] Business eligibility payment issue')).toBe('payment')
    expect(classifyFailure('No valid phone number on contact')).toBe('invalid_number')
    expect(classifyFailure('Your message wallet is empty, so template messages are paused.')).toBe('wallet_empty')
    expect(classifyFailure('[131000] Something went wrong')).toBe('other')
    expect(classifyFailure(null)).toBe('other')
  })
})

describe('summariseResults', () => {
  it('splits recipients into groups and failure reasons', () => {
    const r = summariseResults([
      rec('replied'),
      rec('read'),
      rec('read'),
      rec('delivered'),
      rec('pending'),
      rec('failed', { error_message: '[131026] x' }),
      rec('failed', { error_message: '[131049] y' }),
      rec('failed', { error_message: '[131049] z' }),
    ])
    expect(r.total).toBe(8)
    expect(r.engaged).toBe(3)
    expect(r.segments.read_no_reply).toHaveLength(2)
    expect(r.segments.delivered_not_read).toHaveLength(1)
    expect(r.failedTotal).toBe(3)
    expect(r.failures.map((f) => [f.reason, f.recipients.length])).toEqual([
      ['frequency_limit', 2],
      ['not_on_whatsapp', 1],
    ])
  })
})

describe('retargetRows', () => {
  it('gives each phone once and skips missing ones', () => {
    const rows = retargetRows([
      rec('read', {}, '919800000001'),
      rec('read', {}, '919800000001'),
      rec('read', { contact: undefined }),
      rec('read', { contact: { phone: '919800000002' } } as unknown as Partial<BroadcastRecipient>),
    ])
    expect(rows).toEqual([{ phone: '919800000001', name: 'A' }, { phone: '919800000002' }])
  })
})
