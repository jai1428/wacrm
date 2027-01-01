import { BRAND } from '@/lib/brand'

/**
 * Sends email through Resend's HTTP API (https://resend.com).
 *
 * Turned on by two settings in Vercel:
 *   RESEND_API_KEY  the API key from Resend
 *   EMAIL_FROM      optional sender, e.g. "Metawox <reports@metawox.com>"
 *                   (the domain must be verified in Resend; defaults to
 *                   reports@ the brand domain)
 * Without the key nothing is sent and callers are told email is off.
 */

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
}

export type EmailResult = { ok: true; id: string | null } | { ok: false; off?: true; error: string }

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY)
}

export function emailFrom(): string {
  return process.env.EMAIL_FROM || `${BRAND.name} <reports@${BRAND.domain}>`
}

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/

export async function sendEmail(msg: EmailMessage, fetchImpl: typeof fetch = fetch): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, off: true, error: 'Email is not set up yet.' }
  if (!EMAIL.test(msg.to)) return { ok: false, error: 'Not a valid email address.' }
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
