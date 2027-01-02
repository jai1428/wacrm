import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { workspaceTimeZone } from '@/lib/advisor/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { LOCALE_COOKIE, resolveLocale } from '@/i18n/locales'

/** PUT /api/advisor/settings — { weekly, weekday 1–7 (Monday = 1), hour 0–23 }. Owners and admins. */
export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { weekly?: unknown; weekday?: unknown; hour?: unknown }
    const weekday = Number(body.weekday ?? 1)
    const hour = Number(body.hour ?? 9)
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !Number.isInteger(hour) || hour < 0 || hour > 23) {
      return NextResponse.json({ error: 'Pick a day and an hour.' }, { status: 400 })
    }
    const db = supabaseAdmin()
    // Weekly advice is written in the language of whoever set it up last.
    const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value, process.env.NEXT_PUBLIC_APP_LOCALE)
    const { data, error } = await db
      .from('advisor_settings')
      .upsert(
        {
          account_id: ctx.accountId,
          weekly: body.weekly === true,
          weekday,
          send_hour: hour,
          time_zone: await workspaceTimeZone(db, ctx.accountId),
          locale,
          updated_by: ctx.userId,
        },
        { onConflict: 'account_id' },
      )
      .select('weekly, weekday, send_hour, time_zone, next_run_at')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({
      settings: {
        weekly: data.weekly === true,
        weekday: Number(data.weekday),
        hour: Number(data.send_hour),
        timeZone: data.time_zone as string,
        nextRunAt: (data.next_run_at as string | null) ?? null,
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
