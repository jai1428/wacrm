// /api/partner/clients/[id] — change a client's plan, the partner's own
// price and notes (PATCH), or stop managing the client (DELETE). The
// client's workspace and data are never touched by DELETE; only the
// link goes. Roadmap #37.

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { parseClientUpdate } from '@/lib/partners/input'
import {
  loadPlanIds,
  logPartnerActivity,
  partnerErrorResponse,
  requireClient,
  requirePartner,
} from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const p = await requirePartner()
    const client = await requireClient(p, id, { active: true })
    const plans = await loadPlanIds(p.db)
    const parsed = parseClientUpdate(await request.json().catch(() => null), plans.map((pl) => pl.id))
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const u = parsed.value

    if (u.planId !== undefined) {
      const { error } = await p.db
        .from('subscriptions')
        .update({ plan_id: u.planId, updated_at: new Date().toISOString() })
        .eq('account_id', id)
      if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
      const planName = plans.find((pl) => pl.id === u.planId)?.name ?? u.planId
      await Promise.all([
        logPartnerActivity(p.db, {
          accountId: id,
          actorUserId: p.ctx.userId,
          action: 'partner_plan',
          label: p.partner.display_name,
          details: { plan: planName },
        }),
        logPartnerActivity(p.db, {
          accountId: p.partner.account_id,
          actorUserId: p.ctx.userId,
          action: 'client_plan',
          label: client.name,
          details: { plan: planName },
        }),
      ])
    }

    const own: Record<string, unknown> = {}
    if (u.monthlyPriceInr !== undefined) own.monthly_price_inr = u.monthlyPriceInr
    if (u.notes !== undefined) own.notes = u.notes
    if (Object.keys(own).length) {
      const { error } = await p.db
        .from('partner_clients')
        .update(own)
        .eq('client_account_id', id)
        .eq('partner_account_id', p.partner.account_id)
      if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const p = await requirePartner()
    const client = await requireClient(p, id)
    const { error } = await p.db
      .from('partner_clients')
      .delete()
      .eq('client_account_id', id)
      .eq('partner_account_id', p.partner.account_id)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    await Promise.all([
      logPartnerActivity(p.db, {
        accountId: id,
        actorUserId: p.ctx.userId,
        action: 'partner_left',
        label: p.partner.display_name,
      }),
      logPartnerActivity(p.db, {
        accountId: p.partner.account_id,
        actorUserId: p.ctx.userId,
        action: 'client_removed',
        label: client.name,
      }),
    ])
    return NextResponse.json({ ok: true })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
