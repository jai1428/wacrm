import { BRAND } from '@/lib/brand'

import { smtpConfigFromEnv, smtpSend, type SmtpConfig, type SmtpSocket } from './smtp'

/**
 * Sends email, through one of two services set in Vercel:
 *
 *   A mailbox over SMTP (for example Gmail with an app password):
 *     SMTP_HOST  e.g. smtp.gmail.com
 *     SMTP_PORT  465 (TLS)
 *     SMTP_USER  the mailbox, e.g. reports@yourdomain.com
 *     SMTP_PASS  its app password
 *   or Resend (https://resend.com):
 *     RESEND_API_KEY
 *
 *   EMAIL_FROM  optional sender, e.g. "Metawox Reports <reports@metawox.com>".
 *               With SMTP it defaults to the mailbox itself.
 *
 * SMTP is used when it's set up. Without either, nothing is sent and
 * callers are told email is off.
 */

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
}

export type EmailResult = { ok: true; id: string | null } | { ok: false; off?: true; error: string }

export function emailConfigured(): boolean {
  return Boolean(smtpConfigFromEnv() || process.env.RESEND_API_KEY)
}

export function emailFrom(): string {
  if (process.env.EMAIL_FROM) return process.env.EMAIL_FROM
  const smtp = smtpConfigFromEnv()
  if (smtp) return `${BRAND.name} Reports <${smtp.user}>`
  return `${BRAND.name} <reports@${BRAND.domain}>`
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/

export async function sendEmail(
  msg: EmailMessage,
  fetchImpl: typeof fetch = fetch,
  openSmtp?: (cfg: SmtpConfig) => SmtpSocket,
): Promise<EmailResult> {
  if (!EMAIL.test(msg.to)) return { ok: false, error: 'Not a valid email address.' }
  const smtp = smtpConfigFromEnv()
  if (smtp) {
    try {
      await smtpSend(smtp, { from: emailFrom(), to: msg.to, subject: msg.subject.slice(0, 200), text: msg.text, html: msg.html }, openSmtp)
      return { ok: true, id: null }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message.slice(0, 200) : 'Email could not be sent.' }
    }
  }
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, off: true, error: 'Email is not set up yet.' }
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: emailFrom(), to: [msg.to], subject: msg.subject.slice(0, 200), html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
    })
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string }
    if (!res.ok) return { ok: false, error: (body.message || `Email service answered ${res.status}`).slice(0, 200) }
    return { ok: true, id: body.id ?? null }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 200) : 'Email could not be sent.' }
  }
}
