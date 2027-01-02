import { connect as tlsConnect } from 'node:tls'
import { randomBytes } from 'node:crypto'
import { BRAND } from '@/lib/brand'

/**
 * A small SMTP client for sending report emails through a mailbox such
 * as Gmail (smtp.gmail.com, port 465, an app password). Implicit TLS
 * only, AUTH PLAIN, one recipient per message.
 */

export interface SmtpConfig {
  host: string
  port: number
  user: string
  pass: string
}

export interface MailMessage {
  from: string
  to: string
  subject: string
  text: string
  html: string
}

/** The stream the client talks over (a TLS socket, or a fake in tests). */
export interface SmtpSocket {
  write(data: string): unknown
  on(event: 'data', cb: (chunk: Buffer | string) => void): unknown
  on(event: 'error', cb: (err: Error) => void): unknown
  on(event: 'close', cb: () => void): unknown
  end(): unknown
  setTimeout?(ms: number, cb: () => void): unknown
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')
const wrap76 = (s: string) => s.replace(/.{1,76}/g, '$&\r\n')

/** "Name <a@b.c>" → "a@b.c"; a bare address stays as it is. */
export function addressOf(s: string): string {
  const m = s.match(/<([^<>\s]+@[^<>\s]+)>/)
  return (m ? m[1] : s).trim()
}

function encodeHeader(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`
}

function encodeFrom(s: string): string {
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^<>]+)>\s*$/)
  if (!m || !m[1]) return s.trim()
  return `${encodeHeader(m[1])} <${m[2]}>`
}

/** The whole message: headers plus a text and an HTML part, both base64. */
export function buildMime(msg: MailMessage, now = new Date()): string {
  const boundary = `mwx_${randomBytes(12).toString('hex')}`
  const domain = addressOf(msg.from).split('@')[1] || 'localhost'
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ')
  return [
    `From: ${encodeFrom(clean(msg.from))}`,
    `To: ${clean(msg.to)}`,
    `Subject: ${encodeHeader(clean(msg.subject))}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(msg.text)),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(msg.html)),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

class Replies {
  private buf = ''
  private waiting: ((r: { code: number; text: string }) => void) | null = null
  private queue: { code: number; text: string }[] = []
  private failed: Error | null = null
  private failWaiter: ((e: Error) => void) | null = null

  push(chunk: string) {
    this.buf += chunk
    let lines: string[] = []
    for (;;) {
      const i = this.buf.indexOf('\n')
      if (i < 0) break
      const line = this.buf.slice(0, i).replace(/\r$/, '')
      this.buf = this.buf.slice(i + 1)
      lines.push(line)
      // "250-..." continues; "250 ..." (or a bare code) ends the reply.
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: Number(line.slice(0, 3)), text: lines.join('\n') }
        lines = []
        if (this.waiting) {
          const w = this.waiting
          this.waiting = null
          this.failWaiter = null
          w(reply)
        } else this.queue.push(reply)
      }
    }
  }

  fail(err: Error) {
    this.failed = err
    if (this.failWaiter) {
      const f = this.failWaiter
      this.waiting = null
      this.failWaiter = null
      f(err)
    }
  }

  next(): Promise<{ code: number; text: string }> {
    const q = this.queue.shift()
    if (q) return Promise.resolve(q)
    if (this.failed) return Promise.reject(this.failed)
    return new Promise((resolve, reject) => {
      this.waiting = resolve
      this.failWaiter = reject
    })
  }
}

export class SmtpError extends Error {
  constructor(
    message: string,
    public code?: number,
  ) {
    super(message)
  }
}

/** Sends one message. Resolves when the server has accepted it. */
export async function smtpSend(
  cfg: SmtpConfig,
  msg: MailMessage,
  open: (cfg: SmtpConfig) => SmtpSocket = (c) => tlsConnect({ host: c.host, port: c.port, servername: c.host }),
  timeoutMs = 20_000,
): Promise<void> {
  const sock = open(cfg)
  const replies = new Replies()
  sock.on('data', (c) => replies.push(typeof c === 'string' ? c : c.toString('utf8')))
  sock.on('error', (e) => replies.fail(e))
  sock.on('close', () => replies.fail(new SmtpError('The mail server closed the connection.')))
  sock.setTimeout?.(timeoutMs, () => {
    replies.fail(new SmtpError('The mail server did not answer in time.'))
    sock.end()
  })

  const expect = async (ok: number[], what: string) => {
    const r = await replies.next()
    if (!ok.includes(r.code)) {
      const detail = r.text.split('\n').pop()?.slice(4).trim() || String(r.code)
      throw new SmtpError(`${what}: ${detail}`.slice(0, 200), r.code)
    }
    return r
  }
  const send = (line: string) => sock.write(`${line}\r\n`)

  try {
    await expect([220], 'Mail server greeting')
    send(`EHLO ${BRAND.domain}`)
    await expect([250], 'Mail server hello')
    send(`AUTH PLAIN ${b64(`\u0000${cfg.user}\u0000${cfg.pass}`)}`)
    await expect([235], 'Mail sign-in was refused (check the mailbox and its app password)')
    send(`MAIL FROM:<${addressOf(msg.from)}>`)
    await expect([250], 'Sender refused')
    send(`RCPT TO:<${addressOf(msg.to)}>`)
    await expect([250, 251], 'Recipient refused')
    send('DATA')
    await expect([354], 'Mail server refused the message')
    // Dot-stuffing: a line starting with "." gets another ".".
    const body = buildMime(msg).replace(/\r\n\./g, '\r\n..')
    sock.write(`${body}\r\n.\r\n`)
    await expect([250], 'Mail server refused the message')
    send('QUIT')
  } finally {
    sock.end()
  }
}

/** SMTP settings from Vercel, when all of them are there. */
export function smtpConfigFromEnv(env: Record<string, string | undefined> = process.env): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim()
  const user = env.SMTP_USER?.trim()
  const pass = env.SMTP_PASS?.replace(/\s+/g, '')
  if (!host || !user || !pass) return null
  const port = Number(env.SMTP_PORT) || 465
  return { host, port, user, pass }
}
