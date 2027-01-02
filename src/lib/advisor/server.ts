import type { SupabaseClient } from '@supabase/supabase-js'

import { loadAiConfig } from '@/lib/ai/config'
import { checkAiUse, generateAndRecord } from '@/lib/ai/controls-server'
import type { AccountRole } from '@/lib/auth/roles'
import { BRAND } from '@/lib/brand'
import { parseBusinessReport, parseHealth, parseStages, parseTeamReport } from '@/lib/reports/report'
import { addDays, todayIn } from '@/lib/reports/period'
import { parsePerformance } from '@/lib/templates/performance'
import { hasAiBalance } from '@/lib/wallets/server'
import {
  advisorFacts,
  advisorPrompt,
  advisorSignals,
  askPrompt,
  parseAdvice,
  parseAdvisorReport,
  quickTips,
  type AdvisorInput,
  type AdvisorReport,
  type Tip,
} from './advisor'
import type { ChatMessage } from '@/lib/ai/types'

/** Template results need a longer view than a week to say anything. */
const TEMPLATE_DAYS = 30
export const WEEKLY_DAYS = 7
export const MAX_ADVICE_DAYS = 92
/** One workspace can't ask for fresh advice more often than this. */
export const REWRITE_GAP_MS = 2 * 60_000

async function reportAs(db: SupabaseClient, user: string, kind: string, from: string, to: string, tz: string): Promise<unknown> {
  const { data, error } = await db.rpc('report_as', { p_user: user, p_kind: kind, p_from: from, p_to: to, p_tz: tz })
  if (error) throw new Error(error.message)
  return data
}

/** A report that fails (a new workspace, say) leaves that part out rather than stopping the advice. */
async function optional<T>(p: Promise<unknown>, parse: (raw: unknown) => T): Promise<T | null> {
  try {
    const raw = await p
    return raw == null ? null : parse(raw)
  } catch (err) {
    console.error('[advisor] report skipped:', err)
    return null
  }
}

/** Every report the advice is written from, read exactly as this owner or admin sees them. */
export async function gatherAdvisorInput(db: SupabaseClient, userId: string, from: string, to: string, tz: string): Promise<AdvisorInput> {
  const templatesFrom = addDays(to, -(TEMPLATE_DAYS - 1)) < from ? addDays(to, -(TEMPLATE_DAYS - 1)) : from
  const [business, team, health, stages, templates] = await Promise.all([
    optional(reportAs(db, userId, 'business', from, to, tz), parseBusinessReport),
    optional(reportAs(db, userId, 'team', from, to, tz), parseTeamReport),
    optional(reportAs(db, userId, 'health', from, to, tz), parseHealth),
    optional(reportAs(db, userId, 'stages', from, to, tz), parseStages),
    optional(reportAs(db, userId, 'templates', templatesFrom, to, tz), parsePerformance),
  ])
  return { business, team, health, stages, templates }
}

export async function workspaceTimeZone(db: SupabaseClient, accountId: string): Promise<string> {
  const { data } = await db.from('report_settings').select('time_zone').eq('account_id', accountId).maybeSingle()
  return (data?.time_zone as string | undefined) || 'Asia/Kolkata'
}

const REPORT_COLUMNS = 'id, created_at, created_by, period_from, period_to, ai, ai_skipped, summary, signals, tips'

export async function latestAdvice(db: SupabaseClient, accountId: string): Promise<AdvisorReport | null> {
  const { data } = await db
    .from('advisor_reports')
    .select(REPORT_COLUMNS)
    .eq('account_id', accountId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return parseAdvisorReport(data)
}

export interface WriteAdviceArgs {
  accountId: string
  /** The owner or admin whose view of the reports is used. */
  viewerId: string
  /** Who asked; null for the weekly advice. */
  requestedBy: string | null
  role: AccountRole | null
  from: string
  to: string
  timeZone: string
  locale: string
}

/**
 * Works out the findings and asks the workspace's AI to explain the ones
 * that matter. Without AI (none set up, wallet empty, a limit, an error)
 * the findings are still saved as quick checks. Returns the saved advice.
 */
export async function writeAdvice(db: SupabaseClient, args: WriteAdviceArgs): Promise<AdvisorReport> {
  const input = await gatherAdvisorInput(db, args.viewerId, args.from, args.to, args.timeZone)
  const { data: account } = await db.from('accounts').select('name').eq('id', args.accountId).maybeSingle()
  const workspace = (account?.name as string | undefined) || BRAND.name
  const signals = advisorSignals(input)
  const facts = advisorFacts(input, { workspace, from: args.from, to: args.to })

  let ai = false
  let skipped: 'no_ai' | 'no_balance' | 'blocked' | 'failed' | null = null
  let summary: string | null = null
  let tips: Tip[] = quickTips(signals)

  const config = await loadAiConfig(db, args.accountId, { requireActive: false })
  if (!config) skipped = 'no_ai'
  else if (config.billing === 'metawox' && !(await hasAiBalance(db, args.accountId))) skipped = 'no_balance'
  else {
    const use = { accountId: args.accountId, feature: 'advisor' as const, userId: args.requestedBy, role: args.role }
    const allowed = await checkAiUse(db, use)
    if (!allowed.ok) skipped = 'blocked'
    else {
      try {
        const prompt = advisorPrompt({ facts, signals, locale: args.locale, brand: BRAND.name })
        const result = await generateAndRecord(
          db,
          { ...use, details: { findings: signals.length, weekly: args.requestedBy === null }, outcome: (r) => ({ tips: parseAdvice(r.text, signals)?.tips.length ?? 0 }) },
          { config, ...prompt },
        )
        const parsed = parseAdvice(result.text, signals)
        if (parsed) {
          ai = true
          summary = parsed.summary || null
          // AI's picks first; anything urgent it left out still shows as a quick check.
          const picked = new Set(parsed.tips.map((t) => t.signal))
          const urgent = signals.filter((s) => s.severity === 'high' && !picked.has(s.id)).map((s) => ({ signal: s.id }))
          tips = [...parsed.tips, ...urgent]
        } else {
          skipped = 'failed'
        }
      } catch (err) {
        console.error('[advisor] AI failed:', err)
        skipped = 'failed'
      }
    }
  }

  const { data, error } = await db
    .from('advisor_reports')
    .insert({
      account_id: args.accountId,
      created_by: args.requestedBy,
      period_from: args.from,
      period_to: args.to,
      time_zone: args.timeZone,
      locale: args.locale,
      ai,
      ai_skipped: ai ? null : skipped,
      summary,
      signals,
      tips,
      facts,
    })
    .select(REPORT_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  const report = parseAdvisorReport(data)
  if (!report) throw new Error('advice could not be read back')
  return report
}

/** The weekly advice for one workspace: last 7 days, as the owner sees it, and a notification for owners and admins. */
export async function writeWeeklyAdvice(db: SupabaseClient, accountId: string): Promise<AdvisorReport | null> {
  const [{ data: settings }, { data: owners }] = await Promise.all([
    db.from('advisor_settings').select('time_zone, locale').eq('account_id', accountId).maybeSingle(),
    db.from('profiles').select('user_id, account_role').eq('account_id', accountId).in('account_role', ['owner', 'admin']),
  ])
  const people = (owners ?? []) as { user_id: string; account_role: string }[]
  const viewer = people.find((p) => p.account_role === 'owner') ?? people[0]
  if (!viewer) return null
  const tz = (settings?.time_zone as string | undefined) || (await workspaceTimeZone(db, accountId))
  // The last 7 full days.
  const to = addDays(todayIn(tz), -1)
  const from = addDays(to, -(WEEKLY_DAYS - 1))
  const report = await writeAdvice(db, {
    accountId,
    viewerId: viewer.user_id,
    requestedBy: null,
    role: null,
    from,
    to,
    timeZone: tz,
    locale: (settings?.locale as string | undefined) || 'en',
  })
  const urgent = report.signals.filter((s) => s.severity === 'high').length
  const body = report.summary
    ? report.summary
    : `${report.tips.length} things to look at this week${urgent ? `, ${urgent} need attention now` : ''}.`
  await db.from('notifications').insert(
    people.map((p) => ({
      account_id: accountId,
      user_id: p.user_id,
      type: 'advisor',
      title: 'Your weekly business advice is ready',
      body: body.slice(0, 1000),
    })),
  )
  return report
}

export type AskResult = { ok: true; answer: string } | { ok: false; reason: 'no_advice' | 'no_ai' | 'no_balance' | 'blocked' | 'failed'; message?: string }

/** Answers a question about the numbers behind one piece of advice. */
export async function answerQuestion(
  db: SupabaseClient,
  args: { accountId: string; userId: string; role: AccountRole; reportId: string; question: string; history: ChatMessage[] },
): Promise<AskResult> {
  const { data: row } = await db
    .from('advisor_reports')
    .select('id, facts')
    .eq('id', args.reportId)
    .eq('account_id', args.accountId)
    .maybeSingle()
  if (!row) return { ok: false, reason: 'no_advice' }
  const config = await loadAiConfig(db, args.accountId, { requireActive: false })
  if (!config) return { ok: false, reason: 'no_ai' }
  if (config.billing === 'metawox' && !(await hasAiBalance(db, args.accountId))) return { ok: false, reason: 'no_balance' }
  const use = { accountId: args.accountId, feature: 'advisor' as const, userId: args.userId, role: args.role }
  const allowed = await checkAiUse(db, use)
  if (!allowed.ok) return { ok: false, reason: 'blocked', message: allowed.message }
  try {
    const prompt = askPrompt({ facts: (row.facts ?? {}) as Record<string, unknown>, question: args.question, history: args.history, brand: BRAND.name })
    const result = await generateAndRecord(db, { ...use, details: { question: true } }, { config, ...prompt })
    const answer = result.text.trim()
    return answer ? { ok: true, answer: answer.slice(0, 2000) } : { ok: false, reason: 'failed' }
  } catch (err) {
    console.error('[advisor] question failed:', err)
    return { ok: false, reason: 'failed' }
  }
}
