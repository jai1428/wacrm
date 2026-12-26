// /api/account/partner — the partner that manages this workspace, as
// the client sees it (roadmap #37). Owners and admins can see it; only
// the owner can approve a request (POST) or remove the partner (DELETE).

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { logPartnerActivity } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

async function loadLink(accountId: string) {
  const db = supabaseAdmin()
  const { data } = await db
    .from('partner_clients')
    .select('status, origin, created_at, accepted_at, partner_account_id, partners:partner_account_id(display_name, contact_email, contact_phone)')
    .eq('client_account_id', accountId)
    .maybeSingle()
  if (!data) return null
  const partner = (Array.isArray(data.partners) ? data.partners[0] : data.partners) as {
    display_name: string
    contact_email: string | null
    contact_phone: string | null
  } | null
  return {
    partnerAccountId: data.partner_account_id as string,
    status: data.status as 'pending' | 'active',
    origin: data.origin as 'created' | 'linked',
    requestedAt: data.created_at as string,
    acceptedAt: data.accepted_at as string | null,
    name: partner?.display_name ?? '',
    email: partner?.contact_email ?? null,
    phone: partner?.contact_phone ?? null,
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const link = await loadLink(ctx.accountId)
    if (!link) return NextResponse.json({ partner: null })
    const { partnerAccountId: _omit, ...partner } = link
    void _omit
    return NextResponse.json({ partner, canDecide: ctx.role === 'owner' })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Approve a pending request. */
export async function POST() {
  try {
    const ctx = await requireRole('owner')
    const link = await loadLink(ctx.accountId)
    if (!link || link.status !== 'pending') return NextResponse.json({ error: 'no_request' }, { status: 404 })
    const db = supabaseAdmin()
    const { error } = await db
      .from('partner_clients')
      .update({ status: 'active', accepted_at: new Date().toISOString(), accepted_by: ctx.userId })
      .eq('client_account_id', ctx.accountId)
      .eq('status', 'pending')
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    const { data: me } = await db.from('profiles').select('email').eq('user_id', ctx.userId).maybeSingle()
    if (me?.email) {
      await db.from('partner_requests').delete().eq('partner_account_id', link.partnerAccountId).eq('email', String(me.email).toLowerCase())
    }
    await Promise.all([
      logPartnerActivity(db, { accountId: ctx.accountId, actorUserId: ctx.userId, action: 'partner_approved', label: link.name }),
      logPartnerActivity(db, { accountId: link.partnerAccountId, actorUserId: null, action: 'client_approved', label: ctx.account.name }),
    ])
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Decline a request, or stop a partner managing this workspace. */
export async function DELETE() {
  try {
    const ctx = await requireRole('owner')
    const link = await loadLink(ctx.accountId)
    if (!link) return NextResponse.json({ error: 'no_partner' }, { status: 404 })
    const db = supabaseAdmin()
    const { error } = await db.from('partner_clients').delete().eq('client_account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    await logPartnerActivity(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: link.status === 'pending' ? 'partner_declined' : 'partner_removed',
      label: link.name,
    })
    // A declined request stays "sent" on the partner's side, so declining
    // doesn't tell the partner the email has a workspace. A removal of
    // an approved link is shown to the partner.
    if (link.status === 'active') {
      await logPartnerActivity(db, { accountId: link.partnerAccountId, actorUserId: null, action: 'client_left', label: ctx.account.name })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
