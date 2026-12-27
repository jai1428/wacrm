import { describe, expect, it, vi } from 'vitest'
import {
  NumberToolsError,
  blockEntry,
  blockWaUser,
  explainNumberError,
  getNumberProfile,
  listBlockedWaUsers,
  validUsername,
} from './number-tools'

const conn = { phoneNumberId: '123456789', token: 'test' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('blockEntry', () => {
  it('prefers the phone, falls back to the BSUID, refuses parent ids', () => {
    expect(blockEntry({ phone: '+91 98765 43210', userId: 'IN.1' })).toEqual({ user: '919876543210' })
    expect(blockEntry({ phone: '', userId: 'IN.13491208655302741918' })).toEqual({ user_id: 'IN.13491208655302741918' })
    expect(blockEntry({ userId: 'IN.ENT.1181' })).toBeNull()
    expect(blockEntry({})).toBeNull()
  })
})

describe('validUsername', () => {
  it('follows WhatsApp rules', () => {
    expect(validUsername('@Growwlisting')).toBe('growwlisting')
    expect(validUsername('groww.listing_1')).toBe('groww.listing_1')
    expect(validUsername('ab')).toBeNull()
    expect(validUsername('1234')).toBeNull()
    expect(validUsername('.groww')).toBeNull()
    expect(validUsername('groww.')).toBeNull()
    expect(validUsername('gr..oww')).toBeNull()
    expect(validUsername('groww-listing')).toBeNull()
  })
})

describe('Meta calls', () => {
  it('sends the block body and surfaces a per-number failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json({ block_users: { failed_users: [{ input: '919876543210', errors: [{ code: 139100, message: 'Failed to block', error_data: { details: 'User has not messaged in the last 24 hours' } }] }] } })
    )
    await expect(blockWaUser(conn, { phone: '919876543210' }, fetchImpl)).rejects.toBeInstanceOf(NumberToolsError)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(String(url)).toMatch(/\/123456789\/block_users$/)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ messaging_product: 'whatsapp', block_users: [{ user: '919876543210' }] })
    try {
      await blockWaUser(conn, { phone: '919876543210' }, fetchImpl)
    } catch (err) {
      expect(explainNumberError(err)).toContain('24 hours')
    }
  })
  it('lists blocked users across pages', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ data: [{ wa_id: '911' }], paging: { cursors: { after: 'A' }, next: 'x' } }))
      .mockResolvedValueOnce(json({ data: [{ user_id: 'IN.2' }] }))
    expect(await listBlockedWaUsers(conn, 1000, fetchImpl)).toEqual([
      { phone: '911', userId: null },
      { phone: null, userId: 'IN.2' },
    ])
  })
  it('reads the profile and survives a missing username API', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ verified_name: 'Growwlisting', name_status: 'APPROVED', quality_rating: 'GREEN', official_business_account: { oba_status: 'NOT_STARTED' } }))
      .mockResolvedValueOnce(json({ error: { message: 'Unsupported', code: 100 } }, 400))
    const p = await getNumberProfile(conn, fetchImpl)
    expect(p).toMatchObject({ verifiedName: 'Growwlisting', nameStatus: 'APPROVED', quality: 'GREEN', obaStatus: 'NOT_STARTED', username: null })
  })
})

describe('explainNumberError', () => {
  it('explains common cases', () => {
    expect(explainNumberError(new NumberToolsError('x', 400, 147005))).toContain('another WhatsApp number')
    expect(explainNumberError(new NumberToolsError('expired', 401, 190))).toContain('Reconnect')
    expect(explainNumberError(new Error('x'))).toContain('could not be reached')
  })
})
