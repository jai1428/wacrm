import { describe, expect, it, vi } from 'vitest'
import {
  InstagramApiError,
  explainIgError,
  fetchIgProfile,
  fetchIgUser,
  refreshLongLivedToken,
  sendIgMessage,
} from './api'

function fakeFetch(status: number, body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return vi.fn(async () => new Response(text, { status })) as unknown as typeof fetch
}

describe('instagram api', () => {
  it('reads the account profile with a bearer token', async () => {
    const f = fakeFetch(200, '{"user_id": 17841400000000001, "username": "sharma.traders", "name": "Sharma Traders"}')
    const p = await fetchIgProfile('tok', f)
    expect(p).toEqual({ igUserId: '17841400000000001', username: 'sharma.traders', name: 'Sharma Traders', profilePictureUrl: null })
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(url).toMatch(/^https:\/\/graph\.instagram\.com\/v\d+\.\d\/me\?fields=/)
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })

  it('sends text and attachments in the documented shape', async () => {
    const f = fakeFetch(200, { recipient_id: '123456', message_id: 'aWdfmid' })
    await expect(sendIgMessage('tok', '123456', { kind: 'text', text: 'Hi' }, f)).resolves.toBe('aWdfmid')
    await sendIgMessage('tok', '123456', { kind: 'image', url: 'https://x/y.jpg' }, f)
    const calls = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls
    expect(calls[0][0]).toMatch(/\/me\/messages$/)
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ recipient: { id: '123456' }, message: { text: 'Hi' } })
    expect(JSON.parse(String(calls[1][1].body))).toEqual({
      recipient: { id: '123456' },
      message: { attachment: { type: 'image', payload: { url: 'https://x/y.jpg' } } },
    })
  })

  it('turns Meta errors into InstagramApiError with plain explanations', async () => {
    const f = fakeFetch(400, { error: { message: 'Error validating access token', code: 190 } })
    const err = await sendIgMessage('tok', '123456', { kind: 'text', text: 'Hi' }, f).catch((e) => e)
    expect(err).toBeInstanceOf(InstagramApiError)
    expect(explainIgError(err)).toMatch(/Reconnect Instagram/)
    expect(explainIgError(new InstagramApiError('This message is sent outside of allowed window.', 400, 10))).toMatch(/24 hours/)
  })

  it('refreshes tokens and works out the expiry', async () => {
    const f = fakeFetch(200, { access_token: 'new', expires_in: 5_184_000 })
    const r = await refreshLongLivedToken('old', f)
    expect(r.token).toBe('new')
    expect(new Date(r.expiresAt).getTime()).toBeGreaterThan(Date.now() + 59 * 86_400_000)
  })

  it('never throws when a sender profile is unavailable', async () => {
    expect(await fetchIgUser('tok', '123456', fakeFetch(400, { error: { message: 'nope' } }))).toBeNull()
    expect(await fetchIgUser('tok', '../me', fakeFetch(200, {}))).toBeNull()
  })
})

describe('parseJsonKeepingBigIds', async () => {
  const { parseJsonKeepingBigIds } = await import('./api')
  it('keeps long ids exact and leaves normal numbers alone', () => {
    expect(parseJsonKeepingBigIds('{"user_id": 17841400000000001, "expires_in": 5184000, "list": [12345678901234567]}')).toEqual({
      user_id: '17841400000000001',
      expires_in: 5184000,
      list: ['12345678901234567'],
    })
    expect(parseJsonKeepingBigIds('not json')).toEqual({})
  })
})
