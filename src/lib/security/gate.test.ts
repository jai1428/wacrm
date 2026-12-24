import { describe, expect, it } from 'vitest'
import { decideGate, isUngatedApi, parsePolicy, type SecurityPolicy } from './gate'

const base: SecurityPolicy = {
  account_id: 'a',
  role: 'agent',
  require_two_step: false,
  ip_rules: null,
  deletion_scheduled_for: null,
}
const aal1 = { currentLevel: 'aal1', nextLevel: 'aal1' }
const pending = { currentLevel: 'aal1', nextLevel: 'aal2' }
const aal2 = { currentLevel: 'aal2', nextLevel: 'aal2' }

describe('decideGate', () => {
  it('lets ordinary sessions through', () => {
    expect(decideGate({ aal: aal1, policy: base, ip: '1.2.3.4' })).toBe('ok')
    expect(decideGate({ aal: null, policy: null, ip: null })).toBe('ok')
  })
  it('asks for the code when 2-step is on but not entered', () => {
    expect(decideGate({ aal: pending, policy: base, ip: null })).toBe('verify')
    expect(decideGate({ aal: aal2, policy: base, ip: null })).toBe('ok')
  })
  it('sends people without 2-step to set it up when the workspace requires it', () => {
    const p = { ...base, require_two_step: true }
    expect(decideGate({ aal: aal1, policy: p, ip: null })).toBe('setup')
    expect(decideGate({ aal: pending, policy: p, ip: null })).toBe('verify')
    expect(decideGate({ aal: aal2, policy: p, ip: null })).toBe('ok')
  })
  it('blocks IPs outside the list, before anything else', () => {
    const p = { ...base, ip_rules: ['10.0.0.0/8'] }
    expect(decideGate({ aal: aal2, policy: p, ip: '10.1.1.1' })).toBe('ok')
    expect(decideGate({ aal: pending, policy: p, ip: '11.1.1.1' })).toBe('blocked')
    expect(decideGate({ aal: aal2, policy: p, ip: null })).toBe('blocked')
  })
  it('ignores an empty list', () => {
    expect(decideGate({ aal: aal1, policy: { ...base, ip_rules: [] }, ip: '9.9.9.9' })).toBe('ok')
  })
})

describe('isUngatedApi', () => {
  it('leaves webhooks, cron, the public API and the web chat alone', () => {
    for (const p of ['/api/v1/contacts', '/api/whatsapp/webhook', '/api/automations/cron', '/api/webchat/message', '/api/privacy/cron']) {
      expect(isUngatedApi(p), p).toBe(true)
    }
    expect(isUngatedApi('/api/contacts/1/erase')).toBe(false)
  })
})

describe('parsePolicy', () => {
  it('reads the database answer defensively', () => {
    expect(parsePolicy(null)).toBeNull()
    expect(parsePolicy({ require_two_step: true, ip_rules: ['1.1.1.1', 5] })).toMatchObject({
      require_two_step: true,
      ip_rules: ['1.1.1.1'],
    })
  })
})
