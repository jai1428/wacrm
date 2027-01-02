import { afterEach, describe, expect, it, vi } from 'vitest'

import { emailConfigured, emailFrom, sendEmail } from './send'

const msg = { to: 'owner@example.com', subject: 'Daily report', html: '<p>x</p>', text: 'x' }

describe('sendEmail', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is off without a key', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    expect(emailConfigured()).toBe(false)
    const f = vi.fn()
    expect(await sendEmail(msg, f)).toEqual({ ok: false, off: true, error: 'Email is not set up yet.' })
    expect(f).not.toHaveBeenCalled()
  })

  it('posts to Resend', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('EMAIL_FROM', '')
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'em_1' }), { status: 200 }))
    expect(await sendEmail(msg, f)).toEqual({ ok: true, id: 'em_1' })
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect(JSON.parse(init.body)).toMatchObject({ from: emailFrom(), to: ['owner@example.com'], subject: 'Daily report' })
    expect(emailFrom()).toBe('Metawox <reports@metawox.com>')
  })

  it('reports errors and bad addresses', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test')
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Domain not verified' }), { status: 403 }))
    expect(await sendEmail(msg, f)).toEqual({ ok: false, error: 'Domain not verified' })
    expect(await sendEmail({ ...msg, to: 'nope' }, f)).toEqual({ ok: false, error: 'Not a valid email address.' })
  })
})
