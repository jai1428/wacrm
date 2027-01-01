import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { resolveTimeZone, zonedDayStart, zonedLastNDayKeys } from '@/lib/ai/usage-days'
import { buildUsageReport, type SummaryRow } from '@/lib/ai/usage-report'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const DEFAULT_WINDOW_DAYS = 30
const MAX_WINDOW_DAYS = 366

/**
 * GET /api/ai/usage?days=30&tz=Asia/Kolkata  (owners and admins)
 *
 * Every AI use of the workspace over the last `days` (1–366, default 30),
 * added up in the database (ai_usage_summary): totals, failed and blocked
 * counts, tokens taken from the AI wallet, and breakdowns by AI tool,
 * person (null = automatic), channel and model, plus a zero-filled daily
 * series. Roadmap #80.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const url = new URL(request.url)
    const rawDays = Number(url.searchParams.get('days'))
    // `>= 1`, not just finite: a missing param is Number(null) === 0.
    const days =
      Number.isFinite(rawDays) && rawDays >= 1 ? Math.min(MAX_WINDOW_DAYS, Math.floor(rawDays)) : DEFAULT_WINDOW_DAYS

    const timeZone = resolveTimeZone(url.searchParams.get('tz'))
    const dayKeys = zonedLastNDayKeys(days, timeZone)
    const since = zonedDayStart(dayKeys[0], timeZone)

    const { data, error } = await supabase.rpc('ai_usage_summary', {
      p_account_id: accountId,
      p_since: since.toISOString(),
      p_until: new Date(Date.now() + 60_000).toISOString(),
      p_time_zone: timeZone,
    })
    if (error) {
      console.error('[ai/usage GET] summary error:', error)
      return NextResponse.json({ error: t('ai.loadUsageFailed') }, { status: 500 })
    }
    const report = buildUsageReport((data ?? []) as SummaryRow[], dayKeys)

    // Names for the people who used AI (removed members keep their name here).
    const ids = report.byPerson.map((p) => p.userId).filter((id): id is string => Boolean(id))
    const names: Record<string, string> = {}
    if (ids.length) {
      const { data: people } = await supabaseAdmin().from('profiles').select('user_id, full_name, email').in('user_id', ids)
      for (const p of (people ?? []) as { user_id: string; full_name: string | null; email: string | null }[]) {
        names[p.user_id] = p.full_name?.trim() || p.email || 'Teammate'
      }
    }

    return NextResponse.json({
      window_days: days,
      time_zone: timeZone,
      ...report,
      byPerson: report.byPerson.map((p) => ({ ...p, name: p.userId ? (names[p.userId] ?? 'Former teammate') : null })),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
