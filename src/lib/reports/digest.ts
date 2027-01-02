/**
 * Report digests (roadmap #74): the period a digest covers and the
 * message it sends. Pure functions; the sending lives in digest-server.ts.
 *
 * Digests are written in English for now (email, WhatsApp and the
 * notification all share this text).
 */

import { BRAND } from '@/lib/brand'

import { addDays, previousPeriod, todayIn } from './period'
import {
  changePct,
  costPer,
  daysLeft,
  lowBalance,
  percent,
  type BusinessReport,
  type HealthReport,
  type MemberRow,
  type TeamReport,
} from './report'

export const DIGEST_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number]

export interface DigestPeriod {
  from: string
  to: string
  /** "Thu 31 Dec 2026", "21 – 27 Dec 2026" or "December 2026". */
  label: string
  /** True for an evening daily digest: today so far, not a finished day, so no change figures. */
  partial?: boolean
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const parts = (s: string) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)), d: Number(s.slice(8, 10)) })

function dayLabel(s: string): string {
  const { y, m, d } = parts(s)
  const wd = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${wd} ${d} ${MONTHS[m - 1]} ${y}`
}

function rangeLabel(from: string, to: string): string {
  const a = parts(from)
  const b = parts(to)
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
  if (a.y === b.y) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
  return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
}

/** The hour (0–23) at `at` in a time zone. */
export function hourIn(timeZone: string, at: Date): number {
  try {
    const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at)
    return Number(h) % 24
  } catch {
    return at.getUTCHours()
  }
}

/** Daily digests sent at this hour or later cover today so far. */
export const EVENING_FROM_HOUR = 12

/**
 * The period a digest sent at `at` covers, in the digest's time zone:
 * daily - yesterday when sent before noon, today until the send time
 * when sent at noon or later (an evening report); weekly - the 7 days
 * up to yesterday; monthly - the previous calendar month.
 */
export function digestPeriod(frequency: DigestFrequency, at: Date, timeZone: string): DigestPeriod {
  const today = todayIn(timeZone, at)
  const yesterday = addDays(today, -1)
  if (frequency === 'daily') {
    const hour = hourIn(timeZone, at)
    if (hour >= EVENING_FROM_HOUR) {
      return { from: today, to: today, label: `${dayLabel(today)}, until ${String(hour).padStart(2, '0')}:00`, partial: true }
    }
    return { from: yesterday, to: yesterday, label: dayLabel(yesterday) }
  }
  if (frequency === 'weekly') {
    const from = addDays(today, -7)
    return { from, to: yesterday, label: rangeLabel(from, yesterday) }
  }
  const { y, m } = parts(today)
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  const from = `${py}-${String(pm).padStart(2, '0')}-01`
  const to = addDays(`${y}-${String(m).padStart(2, '0')}-01`, -1)
  return { from, to, label: `${LONG_MONTHS[pm - 1]} ${py}` }
}

/** What the period is compared with: the same number of days just before. */
export function digestComparison(p: Pick<DigestPeriod, 'from' | 'to'>, frequency: DigestFrequency): { from: string; to: string } {
  if (frequency !== 'monthly') return previousPeriod(p)
  // The month before, whatever its length.
  const { y, m } = parts(p.from)
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  return { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: addDays(p.from, -1) }
}

// ------------------------------------------------------------
// Formatting
// ------------------------------------------------------------

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: value !== 0 && Math.abs(value) < 100 ? 2 : 0,
    }).format(value)
  } catch {
    return `${currency} ${Math.round(value)}`
  }
}

const count = (n: number) => new Intl.NumberFormat('en-IN').format(Math.round(n))

function change(a: number, b: number): string {
  const pct = changePct(a, b)
  if (pct == null) return b === 0 && a > 0 ? 'new' : ''
  if (pct === 0) return 'no change'
  return `${pct > 0 ? '+' : ''}${pct}%`
}

function minutes(m: number | null): string {
  if (m == null) return '–'
  if (m < 60) return `${Math.round(m * 10) / 10} min`
  return `${Math.round((m / 60) * 10) / 10} h`
}

// ------------------------------------------------------------
// The digest
// ------------------------------------------------------------

export interface DigestLine {
  label: string
  value: string
  /** "+12%", "no change", "new" or "". */
  change: string
  /** True when the change is bad news (shown in orange). */
  worse?: boolean
}

export interface DigestSection {
  title: string
  lines: DigestLine[]
}

export interface DigestContent {
  title: string
  sections: DigestSection[]
  attention: string[]
  /** One line, safe for a WhatsApp template variable. */
  summary: string
  text: string
  html: string
}

export interface DigestInput {
  name: string
  workspace: string
  period: DigestPeriod
  /** Owners/admins: the business, team and health. Agents: their own numbers. */
  admin: boolean
  business?: BusinessReport | null
  team?: TeamReport | null
  previousTeam?: TeamReport | null
  health?: HealthReport | null
  /** Where "Open reports" links to. */
  url?: string
}

function line(label: string, value: string, a?: number, b?: number, higherIsBetter = true): DigestLine {
  const c = a == null || b == null ? '' : change(a, b)
  const pct = a == null || b == null ? null : changePct(a, b)
  return { label, value, change: c, worse: pct != null && pct !== 0 && (pct > 0) !== higherIsBetter }
}

function businessSection(b: BusinessReport, partial = false): DigestSection {
  const c = b.current
  const p = b.previous
  // Today so far against a whole earlier day would mislead, so no change figures.
  const was = (v: number | undefined) => (partial ? undefined : v)
  const money = (v: number) => formatMoney(v, b.currency)
  const adMoney = (v: number) => formatMoney(v, b.adCurrency ?? b.currency)
  const replied = percent(c.replied, c.leads)
  const cpl = costPer(c.adSpend, c.adLeads)
  const prevCpl = costPer(p.adSpend, p.adLeads)
  const lines: DigestLine[] = [
    line('New leads', count(c.leads), c.leads, was(p.leads)),
    line('Replied to', replied == null ? '–' : `${replied}%`),
    line('Deals won', count(c.dealsWon), c.dealsWon, was(p.dealsWon)),
    line('Revenue won', money(c.revenue), c.revenue, was(p.revenue)),
  ]
  if (c.adSpend > 0 || p.adSpend > 0) {
    lines.push(line('Ad spend', adMoney(c.adSpend), c.adSpend, was(p.adSpend), false))
    lines.push(line('Cost per ad lead', cpl == null ? '–' : adMoney(cpl), cpl ?? undefined, was(prevCpl ?? undefined), false))
  }
  if (b.openPipeline.deals > 0) lines.push(line('Open pipeline', `${money(b.openPipeline.value)} in ${count(b.openPipeline.deals)} deals`))
  return { title: 'Business', lines }
}

function bestMember(members: MemberRow[]): MemberRow | null {
  const active = members.filter((m) => m.wonValue > 0 || m.dealsWon > 0 || m.replies > 0)
  if (!active.length) return null
  return [...active].sort((a, b) => b.wonValue - a.wonValue || b.dealsWon - a.dealsWon || b.replies - a.replies)[0]
}

function teamSection(t: TeamReport, currency: string): DigestSection {
  const total = (k: 'untouched' | 'followUpsOverdue' | 'replies') => t.members.reduce((s, m) => s + m[k], 0)
  const lines: DigestLine[] = [
    line('Replies sent', count(total('replies'))),
    line('Leads with no reply yet', count(total('untouched') + (t.unassigned?.untouched ?? 0))),
    line('Overdue follow-ups', count(total('followUpsOverdue') + (t.unassigned?.followUpsOverdue ?? 0))),
  ]
  const best = bestMember(t.members)
  if (best) {
    const what = best.wonValue > 0 ? `${formatMoney(best.wonValue, currency)} won` : best.dealsWon > 0 ? `${best.dealsWon} deals won` : `${count(best.replies)} replies`
    lines.push(line('Top teammate', `${best.name ?? 'Unnamed'} (${what})`))
  }
  const slow = t.members
    .filter((m) => m.medianMinutes != null && m.answered >= 3 && m.medianMinutes > t.replyTargetMinutes)
    .sort((a, b) => (b.medianMinutes ?? 0) - (a.medianMinutes ?? 0))[0]
  if (slow) lines.push(line('Slowest replies', `${slow.name ?? 'Unnamed'} (${minutes(slow.medianMinutes)}, target ${t.replyTargetMinutes} min)`))
  return { title: 'Team', lines }
}

function mySection(me: MemberRow, before: MemberRow | null, currency: string): DigestSection {
  return {
    title: 'Your numbers',
    lines: [
      line('New chats', count(me.newChats), me.newChats, before?.newChats),
      line('Replies sent', count(me.replies), me.replies, before?.replies),
      line('Typical reply time', minutes(me.medianMinutes), me.medianMinutes ?? undefined, before?.medianMinutes ?? undefined, false),
      line('Leads with no reply yet', count(me.untouched)),
      line('Overdue follow-ups', count(me.followUpsOverdue)),
      line('Deals won', `${count(me.dealsWon)} (${formatMoney(me.wonValue, currency)})`, me.wonValue, before?.wonValue),
    ],
  }
}

/** Things an owner should act on, from the Health report and the team. */
export function digestAttention(health: HealthReport | null | undefined, team?: TeamReport | null): string[] {
  const out: string[] = []
  if (health) {
    const mw = health.wallets.message
    if (mw.balance <= 0 && mw.used30d > 0) out.push('The message wallet is empty, so template messages will stop. Top it up in Wallet.')
    else if (lowBalance(mw.balance, mw.used30d) && mw.used30d > 0) out.push(`The message wallet lasts about ${daysLeft(mw.balance, mw.used30d)} more days.`)
    const ai = health.wallets.ai
    const aiLeft = ai.topupCredits + ai.planCredits
    if (ai.used30d > 0 && lowBalance(aiLeft, ai.used30d)) out.push(`The AI wallet lasts about ${daysLeft(aiLeft, ai.used30d) ?? 0} more days.`)
    if (health.number && health.number.status && health.number.status !== 'connected') out.push('The WhatsApp number is not connected.')
    if (health.number?.quality && ['RED', 'YELLOW', 'LOW', 'MEDIUM'].includes(health.number.quality.toUpperCase())) {
      out.push(`The WhatsApp number's quality rating is ${health.number.quality.toLowerCase()}.`)
    }
    if (health.messages.failed > 0) {
      const top = health.messages.topErrors[0]
      out.push(`${count(health.messages.failed)} messages were not delivered${top ? ` (most often: ${top.title}${top.code ? `, ${top.code}` : ''})` : ''}.`)
    }
    if (health.broadcasts.failed > 0) out.push(`${count(health.broadcasts.failed)} broadcast messages failed.`)
    if (health.automations.failed > 0) out.push(`${count(health.automations.failed)} automation runs failed.`)
    if (health.flows.failed > 0) out.push(`${count(health.flows.failed)} flow runs failed.`)
    if (health.leadForms.errors > 0) out.push(`${count(health.leadForms.errors)} Meta lead form leads could not be saved.`)
    if (health.incomingHooks.errors > 0) out.push(`${count(health.incomingHooks.errors)} incoming webhook calls failed.`)
    const badHooks = health.outgoingWebhooks.filter((h) => h.active && h.failures > 0).length
    if (badHooks > 0) out.push(`${badHooks} outgoing webhooks are failing.`)
    if (health.ai.failed + health.ai.blocked > 0) out.push(`${count(health.ai.failed + health.ai.blocked)} AI replies failed or were stopped by a limit.`)
  }
  if (team?.unassigned && team.unassigned.untouched > 0) out.push(`${count(team.unassigned.untouched)} leads have no one assigned and no reply yet.`)
  return out
}

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim()

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export function buildDigest(input: DigestInput): DigestContent {
  const title = `${input.name}: ${input.period.label}`
  const sections: DigestSection[] = []
  let attention: string[] = []
  const currency = input.business?.currency ?? input.team?.currency ?? 'INR'

  if (input.admin) {
    if (input.business) sections.push(businessSection(input.business, input.period.partial))
    if (input.team && input.team.members.length) sections.push(teamSection(input.team, currency))
    attention = digestAttention(input.health, input.team)
  } else if (input.team) {
    const me = input.team.members[0]
    if (me) {
      sections.push(mySection(me, input.period.partial ? null : input.previousTeam?.members.find((m) => m.userId === me.userId) ?? null, currency))
      if (me.followUpsOverdue > 0) attention.push(`You have ${count(me.followUpsOverdue)} overdue follow-ups.`)
      if (me.untouched > 0) attention.push(`${count(me.untouched)} of your leads have no reply yet.`)
    }
  }

  // The headline numbers in one line (WhatsApp variable, push body).
  const head = sections[0]?.lines.slice(0, 6) ?? []
  let summary = oneLine(head.map((l) => `${l.label} ${l.value}${l.change ? ` (${l.change})` : ''}`).join(', '))
  if (attention.length) summary += `. Needs attention: ${attention.length}`
  if (!summary) summary = 'No activity in this period'
  if (summary.length > 900) summary = `${summary.slice(0, 897)}...`

  const textParts: string[] = [title, `${input.workspace} · ${input.period.label}`, '']
  for (const s of sections) {
    textParts.push(s.title)
    for (const l of s.lines) textParts.push(`- ${l.label}: ${l.value}${l.change ? ` (${l.change})` : ''}`)
    textParts.push('')
  }
  if (attention.length) {
    textParts.push('Needs attention')
    for (const a of attention) textParts.push(`- ${a}`)
    textParts.push('')
  }
  if (!sections.length) textParts.push('No activity in this period.', '')
  if (input.url) textParts.push(`Open reports: ${input.url}`)
  const text = textParts.join('\n').trim()

  const row = (l: DigestLine) =>
    `<tr><td style="padding:6px 0;color:#475467">${esc(l.label)}</td>` +
    `<td style="padding:6px 0;text-align:right;font-weight:600;color:#101828">${esc(l.value)}</td>` +
    `<td style="padding:6px 0 6px 12px;text-align:right;white-space:nowrap;color:${l.worse ? '#B54708' : '#067647'}">${esc(l.change)}</td></tr>`
  const html =
    `<!doctype html><html><body style="margin:0;background:#F2F4F7;font-family:Arial,Helvetica,sans-serif">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:24px">` +
    `<tr><td><div style="font-size:13px;color:#667085">${esc(input.workspace)} · ${esc(BRAND.name)}</div>` +
    `<h1 style="margin:4px 0 20px;font-size:20px;color:#101828">${esc(title)}</h1>` +
    sections
      .map(
        (s) =>
          `<h2 style="margin:20px 0 4px;font-size:15px;color:#101828">${esc(s.title)}</h2>` +
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-top:1px solid #EAECF0">${s.lines.map(row).join('')}</table>`,
      )
      .join('') +
    (attention.length
      ? `<h2 style="margin:20px 0 4px;font-size:15px;color:#B54708">Needs attention</h2><ul style="margin:0;padding-left:18px;font-size:14px;color:#344054">${attention.map((a) => `<li style="margin:4px 0">${esc(a)}</li>`).join('')}</ul>`
      : '') +
    (sections.length ? '' : '<p style="font-size:14px;color:#475467">No activity in this period.</p>') +
    (input.url
      ? `<p style="margin:24px 0 0"><a href="${esc(input.url)}" style="display:inline-block;background:${BRAND.themeColor};color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">Open reports</a></p>`
      : '') +
    `<p style="margin:24px 0 0;font-size:12px;color:#98A2B3">You get this because a workspace admin added you to the “${esc(input.name)}” digest in ${esc(BRAND.name)} Reports.</p>` +
    `</td></tr></table></td></tr></table></body></html>`

  return { title, sections, attention, summary, text, html }
}

// ------------------------------------------------------------
// WhatsApp template values
// ------------------------------------------------------------

/**
 * Values for a template's body variables. One variable gets the title and
 * the numbers; two get the title, then the numbers. Templates with other
 * counts can't carry a digest.
 */
export function digestTemplateValues(variableCount: number, content: Pick<DigestContent, 'title' | 'summary'>): string[] | null {
  if (variableCount === 1) return [oneLine(`${content.title}. ${content.summary}`).slice(0, 1000)]
  if (variableCount === 2) return [oneLine(content.title).slice(0, 200), content.summary]
  return null
}

/** Masks a phone number for the history list: +91•••••43210. */
export function maskPhone(n: string): string {
  const d = n.replace(/[^0-9+]/g, '')
  return d.length <= 5 ? d : `${d.slice(0, 3)}${'•'.repeat(Math.max(d.length - 8, 2))}${d.slice(-5)}`
}

export interface DigestTemplateLike {
  status?: string | null
  body_text: string
  header_type?: string | null
  header_content?: string | null
  buttons?: { type: string; url?: string }[] | null
}

const VARS = /\{\{([A-Za-z0-9_]+)\}\}/g

/**
 * How many body variables a template has if it can carry a digest, or
 * null: it must be approved, have 1 or 2 numbered body variables and
 * nothing else to fill in (no media header, no header or button values).
 */
export function digestTemplateVariables(t: DigestTemplateLike): number | null {
  if ((t.status ?? '').toUpperCase() !== 'APPROVED') return null
  const keys = [...new Set([...t.body_text.matchAll(VARS)].map((m) => m[1]))]
  if (keys.length < 1 || keys.length > 2 || !keys.every((k) => /^\d+$/.test(k))) return null
  if (t.header_type && t.header_type !== 'text') return null
  if (t.header_type === 'text' && /\{\{/.test(t.header_content ?? '')) return null
  if ((t.buttons ?? []).some((b) => b.type === 'COPY_CODE' || (b.type === 'URL' && /\{\{/.test(b.url ?? '')))) return null
  return keys.length
}

/** Phone numbers typed one per line or comma separated: the valid ones and the rest. */
export function parsePhoneList(text: string): { numbers: string[]; invalid: string[] } {
  const numbers: string[] = []
  const invalid: string[] = []
  for (const raw of text.split(/[\n,;]+/)) {
    const v = raw.trim()
    if (!v) continue
    const n = v.replace(/[\s().-]/g, '')
    if (/^\+?[1-9]\d{7,14}$/.test(n)) {
      const withPlus = n.startsWith('+') ? n : `+${n}`
      if (!numbers.includes(withPlus)) numbers.push(withPlus)
    } else invalid.push(v)
  }
  return { numbers, invalid }
}
