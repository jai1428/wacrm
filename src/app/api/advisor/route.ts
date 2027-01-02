import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { MAX_ADVICE_DAYS, REWRITE_GAP_MS, latestAdvice, workspaceTimeZone, writeAdvice } from '@/lib/advisor/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { LOCALE_COOKIE, resolveLocale } from '@/i18n/locales'
import { addDays, isDateString, periodDays, todayIn } from '@/lib/reports/period'
import { hasAiBalance } from '@/lib/wallets/server'

export const maxDuration = 60

/** Whether AI can write advice here right now. */
async function aiState(accountId: string): Promise<'ready' | 'no_ai' | 'no_balance'> {
  const db = supabaseAdmin()
  const config = await loadAiConfig(db, accountId, { requireActive: false })
  if (!config) return 'no_ai'
  if (config.billing === 'metawox' && !(await hasAiBalance(db, accountId))) return 'no_balance'
  return 'ready'
}

/** GET /api/advisor — the latest advice, the weekly schedule and whether AI is ready. Owners and admins. */
export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const [report, settings, ai] = await Promise.all([
      latestAdvice(db, ctx.accountId),
      db.from('advisor_settings').select('weekly, weekday, send_hour, time_zone, next_run_at').eq('account_id', ctx.accountId).maybeSingle(),
      aiState(ctx.accountId),
    ])
    const s = settings.data
    return NextResponse.json({
      report,
      ai,
      settings: {
        weekly: s?.weekly === true,
        weekday: Number(s?.weekday ?? 1),
        hour: Number(s?.send_hour ?? 9),
        timeZone: (s?.time_zone as string | undefined) ?? null,
        nextRunAt: (s?.next_run_at as string | undefined) ?? null,
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/advisor — write fresh advice for a period ({ from, to }). Owners and admins. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { from?: unknown; to?: unknown }
    const db = supabaseAdmin()
    const tz = await workspaceTimeZone(db, ctx.accountId)
    const today = todayIn(tz)
    let from = isDateString(body.from) ? body.from : addDays(today, -29)
    const to = isDateString(body.to) ? body.to : today
    if (from > to || to > addDays(today, 1)) return NextResponse.json({ error: 'Pick a period that has already started.' }, { status: 400 })
    if (periodDays(from, to) > MAX_ADVICE_DAYS) from = addDays(to, -(MAX_ADVICE_DAYS - 1))

    // Fresh advice costs AI credits, so not twice in a row by accident.
    const { data: last } = await db
      .from('advisor_reports')
      .select('created_at')
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (last && Date.now() - Date.parse(last.created_at as string) < REWRITE_GAP_MS) {
      return NextResponse.json({ error: 'Advice was just written. Try again in a couple of minutes.', code: 'too_soon' }, { status: 429 })
    }

    const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value, process.env.NEXT_PUBLIC_APP_LOCALE)
    const report = await writeAdvice(db, {
      accountId: ctx.accountId,
      viewerId: ctx.userId,
      requestedBy: ctx.userId,
      role: ctx.role,
      from,
      to,
      timeZone: tz,
      locale,
    })
    return NextResponse.json({ report })
  } catch (err) {
    return toErrorResponse(err)
  }
}
