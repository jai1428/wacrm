// /api/partner/clients/link — ask to manage an existing workspace
// (roadmap #37). The request goes to the workspace owner, who approves
// or declines it in Settings → Privacy & security. The answer is the
// same whether or not the email owns a workspace, so the hub can't be
// used to find out who uses Metawox.

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { normalizeEmail } from '@/lib/partners/input'
import { logPartnerActivity, partnerErrorResponse, requirePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const p = await requirePartner()
    const limit = checkRateLimit(`partner:link:${p.partner.account_id}`, { limit: 20, windowMs: 60 * 60_000 })
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { email?: unknown } | null
    const email = normalizeEmail(body?.email)
    if (!email) return NextResponse.json({ error: 'owner_email' }, { status: 400 })

    const { count } = await p.db
      .from('partner_clients')
      .select('client_account_id', { count: 'exact', head: true })
      .eq('partner_account_id', p.partner.account_id)
    if ((count ?? 0) >= p.partner.max_clients) {
      return NextResponse.json({ error: 'limit_reached' }, { status: 409 })
    }

    // Recorded for every email, so the hub's "Requests sent" list looks
    // the same whether or not the email owns a workspace.
    const { error: reqError } = await p.db
      .from('partner_requests')
      .upsert(
        { partner_account_id: p.partner.account_id, email, created_by: p.ctx.userId, created_at: new Date().toISOString() },
        { onConflict: 'partner_account_id,email' }
      )
    if (reqError) {
      console.error('[api/partner/clients/link] request failed:', reqError.message)
      return NextResponse.json({ error: 'request_failed' }, { status: 500 })
    }
    await logPartnerActivity(p.db, {
      accountId: p.partner.account_id,
      actorUserId: p.ctx.userId,
      action: 'client_requested',
      label: email,
    })

    const { data: owner } = await p.db
      .from('profiles')
      .select('user_id, account_id')
      .eq('email', email)
      .eq('account_role', 'owner')
      .maybeSingle()

    if (owner && owner.account_id !== p.partner.account_id) {
      const [{ data: existing }, { data: isPartner }] = await Promise.all([
        p.db.from('partner_clients').select('client_account_id').eq('client_account_id', owner.account_id).maybeSingle(),
        p.db.from('partners').select('account_id').eq('account_id', owner.account_id).maybeSingle(),
      ])
      if (!existing && !isPartner) {
        const { error } = await p.db.from('partner_clients').insert({
          client_account_id: owner.account_id,
          partner_account_id: p.partner.account_id,
          status: 'pending',
          origin: 'linked',
          created_by: p.ctx.userId,
        })
        if (!error) {
          await Promise.all([
            p.db.from('notifications').insert({
              account_id: owner.account_id,
              user_id: owner.user_id,
              type: 'partner_request',
              actor_user_id: p.ctx.userId,
              title: `${p.partner.display_name} wants to manage your workspace`,
              body: 'Approve or decline in Settings → Privacy & security.',
            }),
            logPartnerActivity(p.db, {
              accountId: owner.account_id,
              actorUserId: p.ctx.userId,
              action: 'partner_requested',
              label: p.partner.display_name,
            }),
          ])
        }
      }
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}

/** Cancel a request the partner sent (by email). */
export async function DELETE(request: Request) {
  try {
    const p = await requirePartner()
    const email = normalizeEmail(new URL(request.url).searchParams.get('email'))
    if (!email) return NextResponse.json({ error: 'owner_email' }, { status: 400 })
    await p.db.from('partner_requests').delete().eq('partner_account_id', p.partner.account_id).eq('email', email)
    const { data: owner } = await p.db
      .from('profiles')
      .select('account_id')
      .eq('email', email)
      .eq('account_role', 'owner')
      .maybeSingle()
    if (owner) {
      await p.db
        .from('partner_clients')
        .delete()
        .eq('client_account_id', owner.account_id)
        .eq('partner_account_id', p.partner.account_id)
        .eq('status', 'pending')
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
