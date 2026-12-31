// /api/ads/spend — the ad account whose spend the Ads page shows (roadmap #61).
//   GET     { connected, settings, canEdit }                 agents and up
//   PUT     { adAccountId, access? }  check with Meta, save, read 90 days   admins
//   DELETE  disconnect and remove the stored spend          admins

import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { normalizeAdAccountId } from '@/lib/ads/spend'
import { fetchAdAccount } from '@/lib/ads/spend-api'
import { loadSpendRow, publicSettings, spendBearer, syncSpend } from '@/lib/ads/spend-sync'
import { checkRateLimit } from '@/lib/rate-limit'
import { encrypt } from '@/lib/whatsapp/encryption'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  try {
    const ctx = await requireRole('agent')
    const row = await loadSpendRow(supabaseAdmin(), ctx.accountId)
    return NextResponse.json({
      connected: Boolean(row),
      settings: row ? publicSettings(row) : null,
      canEdit: ctx.role === 'owner' || ctx.role === 'admin',
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin')
    if (!checkRateLimit(`ad-spend-connect:${ctx.accountId}`, { limit: 10, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'Too many tries. Wait a minute.' }, { status: 429 })
    }
    const body = (await request.json().catch(() => ({}))) as { adAccountId?: unknown; access?: unknown }
    const adAccountId = normalizeAdAccountId(body.adAccountId)
    if (!adAccountId) return NextResponse.json({ error: 'bad_id' }, { status: 400 })
    const pasted = typeof body.access === 'string' ? body.access.trim() : ''
    if (pasted && (pasted.length < 20 || pasted.length > 1000 || /\s/.test(pasted))) {
      return NextResponse.json({ error: 'bad_access' }, { status: 400 })
    }

    const db = supabaseAdmin()
    const existing = await loadSpendRow(db, ctx.accountId)
    // A new pasted access replaces the saved one; none keeps it (same ad account) or falls back to WhatsApp.
    const keepOwn = !pasted && existing?.own_access && existing.ad_account_id === adAccountId ? existing.own_access : null
    const bearer = pasted || (await spendBearer(db, ctx.accountId, keepOwn))
    if (!bearer) return NextResponse.json({ error: 'no_access' }, { status: 400 })

    const check = await fetchAdAccount(adAccountId, bearer)
    if (!check.ok) return NextResponse.json({ error: 'meta', detail: check.error }, { status: 400 })

    const { error } = await db.from('ad_spend_settings').upsert(
      {
        account_id: ctx.accountId,
        ad_account_id: adAccountId,
        own_access: pasted ? encrypt(pasted) : keepOwn,
        account_name: check.info.name,
        currency: check.info.currency,
        timezone: check.info.timezone,
        connected_at: existing?.ad_account_id === adAccountId ? existing.connected_at : new Date().toISOString(),
        last_error: null,
        updated_by: ctx.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' }
    )
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    if (existing && existing.ad_account_id !== adAccountId) {
      await db.from('ad_spend_daily').delete().eq('account_id', ctx.accountId)
      await db.from('ad_spend_settings').update({ history_from: null }).eq('account_id', ctx.accountId)
    }
    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: 'connected',
      entity_type: 'ad_account',
      entity_label: check.info.name ? `${check.info.name} (${adAccountId})` : adAccountId,
      details: { ownAccess: Boolean(pasted || keepOwn) },
    })

    const sync = await syncSpend(db, ctx.accountId, 90)
    const row = await loadSpendRow(db, ctx.accountId)
    return NextResponse.json({
      ok: true,
      settings: row ? publicSettings(row) : null,
      synced: sync.ok ? sync.rows : null,
      syncError: sync.ok ? null : sync.error,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const row = await loadSpendRow(db, ctx.accountId)
    if (!row) return NextResponse.json({ ok: true })
    await db.from('ad_spend_daily').delete().eq('account_id', ctx.accountId)
    await db.from('ad_spend_settings').delete().eq('account_id', ctx.accountId)
    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: 'disconnected',
      entity_type: 'ad_account',
      entity_label: row.account_name ? `${row.account_name} (${row.ad_account_id})` : row.ad_account_id,
      details: {},
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
