import type { SupabaseClient } from '@supabase/supabase-js'

import { BRAND } from '@/lib/brand'
import { sendEmail } from '@/lib/email/send'
import { MessageWalletEmptyError } from '@/lib/billing/template-fee'
import { decrypt } from '@/lib/whatsapp/encryption'
import { sendTemplateMessage } from '@/lib/whatsapp/meta-api'
import type { MessageTemplate } from '@/types'

import {
  buildDigest,
  digestComparison,
  digestPeriod,
  digestTemplateValues,
  digestTemplateVariables,
  maskPhone,
  type DigestContent,
  type DigestFrequency,
  type DigestPeriod,
} from './digest'
import { parseBusinessReport, parseHealth, parseTeamReport } from './report'

/**
 * Sends one digest (roadmap #74): builds each recipient's digest with
 * their own permissions (report_as, migration 124), then sends it as a
 * notification (with phone push), by email and on WhatsApp, and records
 * every send in report_digest_runs.
 */

export interface DigestRow {
  id: string
  account_id: string
  created_by: string | null
  name: string
  frequency: DigestFrequency
  time_zone: string
  recipients: string[]
  notify: boolean
  email: boolean
  whatsapp: boolean
  whatsapp_numbers: string[]
  whatsapp_template_id: string | null
}

export interface RunLine {
  channel: 'notify' | 'email' | 'whatsapp'
  target: string
  status: 'sent' | 'failed' | 'skipped'
  detail: string | null
}

export interface RunResult {
  period: DigestPeriod
  lines: RunLine[]
  summary: string
}

const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300)

async function reportAs(db: SupabaseClient, user: string, kind: string, from: string, to: string, tz: string): Promise<unknown> {
  const { data, error } = await db.rpc('report_as', { p_user: user, p_kind: kind, p_from: from, p_to: to, p_tz: tz })
  if (error) throw new Error(error.message)
  return data
}

/** What a run did, in a few words for the digest list. */
export function runSummary(lines: RunLine[]): string {
  const n = (s: RunLine['status']) => lines.filter((l) => l.status === s).length
  const parts = [`Sent ${n('sent')}`]
  if (n('failed')) parts.push(`failed ${n('failed')}`)
  if (n('skipped')) parts.push(`skipped ${n('skipped')}`)
  const firstError = lines.find((l) => l.status === 'failed')?.detail
  return `${parts.join(', ')}${firstError ? ` (${firstError})` : ''}`.slice(0, 300)
}

export async function runDigest(db: SupabaseClient, digestId: string, opts: { at?: Date; manual?: boolean } = {}): Promise<RunResult | null> {
  const { data: row } = await db
    .from('report_digests')
    .select('id, account_id, created_by, name, frequency, time_zone, recipients, notify, email, whatsapp, whatsapp_numbers, whatsapp_template_id')
    .eq('id', digestId)
    .maybeSingle()
  if (!row) return null
  const d = row as DigestRow
  const at = opts.at ?? new Date()
  const period = digestPeriod(d.frequency, at, d.time_zone)
  const before = digestComparison(period, d.frequency)
  const { data: account } = await db.from('accounts').select('name').eq('id', d.account_id).maybeSingle()
  const workspace = (account?.name as string | undefined) || BRAND.name
  const url = `${BRAND.url}/reports?period=custom&from=${period.from}&to=${period.to}`

  // Each viewer's digest, built once.
  const cache = new Map<string, Promise<{ admin: boolean; content: DigestContent }>>()
  const digestFor = (user: string) => {
    let p = cache.get(user)
    if (!p) {
      p = (async () => {
        const role = (await reportAs(db, user, 'role', period.from, period.to, d.time_zone)) as { admin?: boolean } | null
        const admin = role?.admin === true
        if (admin) {
          const [business, team, health] = await Promise.all([
            reportAs(db, user, 'business', period.from, period.to, d.time_zone),
            reportAs(db, user, 'team', period.from, period.to, d.time_zone),
            reportAs(db, user, 'health', period.from, period.to, d.time_zone),
          ])
          return {
            admin,
            content: buildDigest({
              name: d.name, workspace, period, admin, url,
              business: parseBusinessReport(business), team: parseTeamReport(team), health: parseHealth(health),
            }),
          }
        }
        const [team, previousTeam] = await Promise.all([
          reportAs(db, user, 'team', period.from, period.to, d.time_zone),
          reportAs(db, user, 'team', before.from, before.to, d.time_zone),
        ])
        return {
          admin,
          content: buildDigest({ name: d.name, workspace, period, admin, url, team: parseTeamReport(team), previousTeam: parseTeamReport(previousTeam) }),
        }
      })()
      cache.set(user, p)
    }
    return p
  }

  const lines: RunLine[] = []
  const recipients = d.recipients ?? []
  const { data: profiles } = recipients.length
    ? await db.from('profiles').select('user_id, full_name, email').eq('account_id', d.account_id).in('user_id', recipients)
    : { data: [] }
  const people = (profiles ?? []) as { user_id: string; full_name: string | null; email: string | null }[]

  for (const person of people) {
    const who = person.full_name || person.email || 'Teammate'
    let content: DigestContent
    try {
      content = (await digestFor(person.user_id)).content
    } catch (err) {
      if (d.notify) lines.push({ channel: 'notify', target: who, status: 'failed', detail: short(err) })
      if (d.email) lines.push({ channel: 'email', target: who, status: 'failed', detail: short(err) })
      continue
    }
    if (d.notify) {
      const body = content.attention.length
        ? `${content.summary}. ${content.attention.slice(0, 2).join(' ')}`
        : content.summary
      const { error } = await db.from('notifications').insert({
        account_id: d.account_id,
        user_id: person.user_id,
        type: 'report_digest',
        title: content.title.slice(0, 200),
        body: body.slice(0, 1000),
      })
      lines.push({ channel: 'notify', target: who, status: error ? 'failed' : 'sent', detail: error ? short(error.message) : null })
    }
    if (d.email) {
      if (!person.email) {
        lines.push({ channel: 'email', target: who, status: 'skipped', detail: 'No email address' })
      } else {
        const res = await sendEmail({ to: person.email, subject: content.title, html: content.html, text: content.text })
        lines.push({
          channel: 'email',
          target: person.email,
          status: res.ok ? 'sent' : 'off' in res && res.off ? 'skipped' : 'failed',
          detail: res.ok ? null : res.error,
        })
      }
    }
  }
  // Recipients who have left the workspace.
  for (const id of recipients) {
    if (!people.some((p) => p.user_id === id)) lines.push({ channel: 'notify', target: 'Former teammate', status: 'skipped', detail: 'No longer in this workspace' })
  }

  if (d.whatsapp && d.whatsapp_numbers?.length) {
    lines.push(...(await sendWhatsApp(db, d, digestFor)))
  }

  const summary = lines.length ? runSummary(lines) : 'Nothing to send: add recipients or a channel'
  if (lines.length) {
    await db.from('report_digest_runs').insert(
      lines.map((l) => ({
        digest_id: d.id,
        account_id: d.account_id,
        period_from: period.from,
        period_to: period.to,
        channel: l.channel,
        target: l.target.slice(0, 120),
        status: l.status,
        detail: l.detail?.slice(0, 300) ?? null,
        manual: opts.manual === true,
      })),
    )
  }
  await db
    .from('report_digests')
    .update({ last_status: summary, ...(opts.manual ? { last_run_at: new Date().toISOString() } : {}) })
    .eq('id', d.id)
  return { period, lines, summary }
}

/** WhatsApp goes out from the workspace's own number with its chosen template. */
async function sendWhatsApp(
  db: SupabaseClient,
  d: DigestRow,
  digestFor: (user: string) => Promise<{ admin: boolean; content: DigestContent }>,
): Promise<RunLine[]> {
  const numbers = d.whatsapp_numbers
  const fail = (detail: string, status: RunLine['status'] = 'failed'): RunLine[] =>
    numbers.map((n) => ({ channel: 'whatsapp', target: maskPhone(n), status, detail }))

  if (!d.whatsapp_template_id) return fail('Choose a WhatsApp template for this digest', 'skipped')
  const { data: tpl } = await db.from('message_templates').select('*').eq('id', d.whatsapp_template_id).eq('account_id', d.account_id).maybeSingle()
  if (!tpl) return fail('The WhatsApp template was deleted')
  const template = tpl as MessageTemplate
  const vars = digestTemplateVariables(template)
  if (vars == null) return fail('The template must be approved and have 1 or 2 variables')

  const { data: config } = await db.from('whatsapp_config').select('phone_number_id, access_token, status').eq('account_id', d.account_id).maybeSingle()
  if (!config?.phone_number_id || !config.access_token || config.status !== 'connected') return fail('The WhatsApp number is not connected')

  // The business view of whoever set the digest up (or the workspace owner).
  const { data: admins } = await db
    .from('profiles')
    .select('user_id, account_role')
    .eq('account_id', d.account_id)
    .in('account_role', ['owner', 'admin'])
  const adminIds = ((admins ?? []) as { user_id: string; account_role: string }[])
    .sort((a, b) => (a.account_role === 'owner' ? -1 : 0) - (b.account_role === 'owner' ? -1 : 0))
    .map((a) => a.user_id)
  const viewer = d.created_by && adminIds.includes(d.created_by) ? d.created_by : adminIds[0]
  if (!viewer) return fail('No owner or admin to build the digest for')

  let content: DigestContent
  try {
    content = (await digestFor(viewer)).content
  } catch (err) {
    return fail(short(err))
  }
  const values = digestTemplateValues(vars, content)
  if (!values) return fail('The template must have 1 or 2 variables')

  let accessToken: string
  try {
    accessToken = decrypt(config.access_token as string)
  } catch {
    return fail('The WhatsApp connection needs to be set up again')
  }

  const out: RunLine[] = []
  for (const n of numbers) {
    try {
      await sendTemplateMessage({
        phoneNumberId: config.phone_number_id as string,
        accessToken,
        to: n.replace(/\D/g, ''),
        accountId: d.account_id,
        templateName: template.name,
        language: template.language ?? 'en_US',
        template,
        messageParams: { body: values },
      })
      out.push({ channel: 'whatsapp', target: maskPhone(n), status: 'sent', detail: null })
    } catch (err) {
      out.push({
        channel: 'whatsapp',
        target: maskPhone(n),
        status: 'failed',
        detail: err instanceof MessageWalletEmptyError ? 'The message wallet is empty' : short(err),
      })
    }
  }
  return out
}
