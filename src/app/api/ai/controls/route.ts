import { NextResponse } from 'next/server'

import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { hasMinRole } from '@/lib/auth/roles'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { forgetControls, loadControls } from '@/lib/ai/controls-server'
import { PERSON_FEATURES, parseControls, roleMayUse, workspaceColumns, type AiControls } from '@/lib/ai/controls'
import { loadWalletSettings } from '@/lib/wallets/server'

function monthStartIso(timeZone: string): string {
  // First day of this month at 00:00 in the workspace's time zone.
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(now)
  const y = Number(parts.find((p) => p.type === 'year')?.value)
  const m = Number(parts.find((p) => p.type === 'month')?.value)
  const guess = new Date(Date.UTC(y, m - 1, 1))
  const local = new Date(guess.toLocaleString('en-US', { timeZone }))
  const offset = local.getTime() - guess.getTime()
  return new Date(guess.getTime() - offset).toISOString()
}

function showValue(v: unknown): string | number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
    return entries.length ? entries.map(([k, x]) => `${k}: ${x}`).join(', ') : null
  }
  return v as string | number
}

/** { column: { from, to } } for the activity log. */
function changesBetween(a: Record<string, unknown>, b: Record<string, unknown>) {
  const out: Record<string, { from: unknown; to: unknown }> = {}
  for (const k of Object.keys(b)) {
    if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) out[k] = { from: showValue(a[k]), to: showValue(b[k]) }
  }
  return out
}

function publicControls(c: AiControls) {
  return {
    featureAccess: Object.fromEntries(PERSON_FEATURES.map((f) => [f, c.featureAccess[f] ?? 'everyone'])),
    monthlyCapCredits: c.monthlyCapCredits,
    featureCaps: c.featureCaps,
    personDailyCapCredits: c.personDailyCapCredits,
    atCap: c.atCap,
    timeZone: c.timeZone,
    platformBlocked: c.platformBlocked,
    platformCapCredits: c.platformCapCredits,
  }
}

/**
 * GET /api/ai/controls — the workspace's AI controls (roadmap #80).
 * Everyone gets which AI tools they may use; owners and admins also get
 * the limits and this month's usage per AI tool.
 */
export async function GET() {
  try {
    const { supabase, accountId, role } = await getCurrentAccount()
    const controls = await loadControls(supabaseAdmin(), accountId, true)
    const allowed = Object.fromEntries(PERSON_FEATURES.map((f) => [f, !controls.platformBlocked && roleMayUse(controls, f, role)]))
    if (!hasMinRole(role, 'admin')) return NextResponse.json({ allowed })

    const [settings, { data: month }] = await Promise.all([
      loadWalletSettings(supabaseAdmin()),
      supabase.rpc('ai_usage_summary', {
        p_account_id: accountId,
        p_since: monthStartIso(controls.timeZone),
        p_until: new Date(Date.now() + 60_000).toISOString(),
        p_time_zone: controls.timeZone,
      }),
    ])
    const byFeature: Record<string, number> = {}
    let monthTokens = 0
    for (const r of (month ?? []) as { mode: string; status: string; total_tokens: number | string }[]) {
      if (r.status !== 'ok') continue
      const n = Number(r.total_tokens) || 0
      byFeature[r.mode] = (byFeature[r.mode] ?? 0) + n
      if (r.mode !== 'help') monthTokens += n
    }
    return NextResponse.json({
      allowed,
      controls: { ...publicControls(controls), platformNote: controls.platformNote },
      month: { tokens: monthTokens, byFeature },
      tokensPerCredit: settings.tokensPerCredit,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/ai/controls (owners and admins) — save the workspace's AI controls. Platform limits can't be changed here. */
export async function PUT(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 })
    const next = parseControls({
      feature_access: body.featureAccess,
      monthly_cap_credits: body.monthlyCapCredits,
      feature_caps: body.featureCaps,
      person_daily_cap_credits: body.personDailyCapCredits,
      at_cap: body.atCap,
    })
    const db = supabaseAdmin()
    const before = await loadControls(db, accountId, true)
    const capChanged =
      before.monthlyCapCredits !== next.monthlyCapCredits ||
      JSON.stringify(before.featureCaps) !== JSON.stringify(next.featureCaps)
    const { error } = await db.from('ai_controls').upsert(
      {
        account_id: accountId,
        ...workspaceColumns(next),
        updated_by: userId,
        updated_at: new Date().toISOString(),
        // A new limit gets fresh 80% / 100% alerts.
        ...(capChanged ? { alert_period: null, alert_level: 0 } : {}),
      },
      { onConflict: 'account_id' },
    )
    if (error) {
      console.error('[ai/controls PUT] save failed:', error)
      return NextResponse.json({ error: 'Could not save the AI limits. Try again.' }, { status: 500 })
    }
    forgetControls(accountId)
    await db.from('activity_log').insert({
      account_id: accountId,
      actor_user_id: userId,
      action: 'updated',
      entity_type: 'ai_controls',
      entity_id: null,
      entity_label: 'AI usage limits',
      details: { changes: changesBetween(workspaceColumns(before), workspaceColumns(next)) },
    })
    const saved = await loadControls(db, accountId, true)
    return NextResponse.json({ controls: { ...publicControls(saved), platformNote: saved.platformNote } })
  } catch (err) {
    return toErrorResponse(err)
  }
}
