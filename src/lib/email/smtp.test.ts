import { afterEach, describe, expect, it, vi } from 'vitest'

import { sendEmail } from './send'
import { addressOf, buildMime, smtpConfigFromEnv, smtpSend, type SmtpSocket } from './smtp'

/** A pretend mail server: answers each command with the next reply. */
function fakeServer(replies: Record<string, string>) {
  const written: string[] = []
  const handlers: { data?: (c: string) => void; close?: () => void } = {}
  let inData = false
  const sock: SmtpSocket = {
    write(data: string) {
      written.push(data)
      const answer = (line: string) => setTimeout(() => handlers.data?.(line), 0)
      if (inData) {
        if (data.endsWith('\r\n.\r\n')) {
          inData = false
          answer(replies.END ?? '250 2.0.0 OK queued\r\n')
        }
        return true
      }
      const cmd = data.split(/[ :\r]/)[0].toUpperCase()
      if (cmd === 'DATA') inData = true
      if (cmd === 'QUIT') return true
      answer(replies[cmd] ?? '250 OK\r\n')
      return true
    },
    on(event: string, cb: (...a: never[]) => void) {
      if (event === 'data') handlers.data = cb as unknown as (c: string) => void
      if (event === 'close') handlers.close = cb as unknown as () => void
      return sock
    },
    end() {
      return sock
    },
  } as SmtpSocket
  setTimeout(() => handlers.data?.('220 smtp.example.com ESMTP ready\r\n'), 0)
  return { sock, written }
}

const cfg = { host: 'smtp.example.com', port: 465, user: 'jai@example.com', pass: 'app-pass' }
const msg = { from: 'Metawox Reports <jai@example.com>', to: 'richa@example.com', subject: 'Daily report: Fri 1 Jan', text: 'Hi\n.hidden line', html: '<p>Hi</p>' }

describe('smtpSend', () => {
  it('signs in and sends the message', async () => {
    const s = fakeServer({ EHLO: '250-smtp.example.com\r\n250-AUTH PLAIN LOGIN\r\n250 SMTPUTF8\r\n', AUTH: '235 2.7.0 Accepted\r\n', DATA: '354 Go ahead\r\n' })
    await smtpSend(cfg, msg, () => s.sock)
    const all = s.written.join('')
    expect(all).toContain('EHLO metawox.com\r\n')
    expect(all).toContain(`AUTH PLAIN ${Buffer.from('\u0000jai@example.com\u0000app-pass').toString('base64')}\r\n`)
    expect(all).toContain('MAIL FROM:<jai@example.com>\r\n')
    expect(all).toContain('RCPT TO:<richa@example.com>\r\n')
    expect(all).toMatch(/\r\n\.\r\n$|QUIT\r\n$/)
  })

  it('explains a refused sign-in', async () => {
    const s = fakeServer({ AUTH: '535-5.7.8 Username and Password not accepted.\r\n535 5.7.8 Learn more\r\n' })
    await expect(smtpSend(cfg, msg, () => s.sock)).rejects.toThrow(/sign-in was refused/)
  })

  it('reports a refused recipient', async () => {
    const s = fakeServer({ AUTH: '235 OK\r\n', RCPT: '550 5.1.1 No such user\r\n' })
    await expect(smtpSend(cfg, msg, () => s.sock)).rejects.toThrow('Recipient refused: 5.1.1 No such user')
  })
})

describe('buildMime', () => {
  it('encodes headers and both parts', () => {
    const m = buildMime({ ...msg, subject: 'रिपोर्ट', from: 'जय <jai@example.com>' }, new Date('2027-01-02T00:00:00Z'))
    expect(m).toContain(`Subject: =?UTF-8?B?${Buffer.from('रिपोर्ट').toString('base64')}?=`)
    expect(m).toMatch(/^From: =\?UTF-8\?B\?.+\?= <jai@example\.com>\r\n/)
    expect(m).toContain('Date: Sat, 02 Jan 2027 00:00:00 GMT')
    expect(m).toContain('Content-Type: text/plain; charset=UTF-8')
    expect(m).toContain('Content-Type: text/html; charset=UTF-8')
    expect(m).not.toMatch(/\r\nSubject:.*\n(?!\r)/)
    expect(addressOf('A <b@c.d>')).toBe('b@c.d')
  })
})

describe('email settings', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('needs host, mailbox and password; strips spaces from app passwords', () => {
    expect(smtpConfigFromEnv({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@b.c' })).toBeNull()
    expect(smtpConfigFromEnv({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@b.c', SMTP_PASS: 'abcd efgh ijkl mnop' })).toEqual({
      host: 'smtp.gmail.com', port: 465, user: 'a@b.c', pass: 'abcdefghijklmnop',
    })
  })

  it('sends through SMTP when it is set up', async () => {
    vi.stubEnv('SMTP_HOST', 'smtp.example.com')
    vi.stubEnv('SMTP_USER', 'jai@example.com')
    vi.stubEnv('SMTP_PASS', 'app-pass')
    vi.stubEnv('EMAIL_FROM', '')
    vi.stubEnv('RESEND_API_KEY', '')
    const s = fakeServer({ AUTH: '235 OK\r\n', DATA: '354 Go\r\n' })
    const f = vi.fn()
    expect(await sendEmail({ to: 'richa@example.com', subject: 'x', text: 'x', html: 'x' }, f, () => s.sock)).toEqual({ ok: true, id: null })
    expect(f).not.toHaveBeenCalled()
    expect(s.written.join('')).toContain('MAIL FROM:<jai@example.com>')
  })
})
