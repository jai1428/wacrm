// /api/partner/clients — set up a new client workspace (roadmap #37).
//
// Creates the owner's login (which creates their workspace, with the
// chosen industry's starter pack), names the workspace, puts it on the
// chosen plan and links it to the partner. Metawox doesn't send email,
// so the answer includes a set-password link the partner shares with
// the owner (the same way team invites work).

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { INDUSTRIES } from '@/lib/custom-fields/industry-packs'
import { getBaseUrl } from '@/lib/http/base-url'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { parseNewClient, setupLinkUrl } from '@/lib/partners/input'
import { loadPlanIds, logPartnerActivity, partnerErrorResponse, requirePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const p = await requirePartner()
    const limit = checkRateLimit(`partner:create:${p.partner.account_id}`, { limit: 20, windowMs: 60 * 60_000 })
    if (!limit.success) return rateLimitResponse(limit)

    const plans = await loadPlanIds(p.db)
    const parsed = parseNewClient(await request.json().catch(() => null), {
      industries: INDUSTRIES.map((i) => i.key),
      plans: plans.map((pl) => pl.id),
    })
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const input = parsed.value

    const { count } = await p.db
      .from('partner_clients')
      .select('client_account_id', { count: 'exact', head: true })
      .eq('partner_account_id', p.partner.account_id)
    if ((count ?? 0) >= p.partner.max_clients) {
      return NextResponse.json({ error: 'limit_reached' }, { status: 409 })
    }

    const base = getBaseUrl(request, 'POST /api/partner/clients')
    const { data: link, error: linkError } = await p.db.auth.admin.generateLink({
      type: 'invite',
      email: input.ownerEmail,
      options: {
        data: { full_name: input.ownerName, ...(input.industry ? { industry: input.industry } : {}) },
        redirectTo: `${base}/auth/callback?next=/reset-password`,
      },
    })
    if (linkError || !link?.user || !link.properties?.hashed_token) {
      const msg = linkError?.message ?? ''
      if (linkError && (linkError.status === 422 || /already|exists|registered/i.test(msg))) {
        return NextResponse.json({ error: 'email_taken' }, { status: 409 })
      }
      console.error('[api/partner/clients] invite failed:', msg)
      return NextResponse.json({ error: 'create_failed' }, { status: 500 })
    }

    const { data: profile } = await p.db
      .from('profiles')
      .select('account_id')
      .eq('user_id', link.user.id)
      .maybeSingle()
    const clientId = profile?.account_id as string | undefined
    if (!clientId) {
      console.error('[api/partner/clients] no workspace for new user', link.user.id)
      return NextResponse.json({ error: 'create_failed' }, { status: 500 })
    }

    await p.db.from('accounts').update({ name: input.businessName }).eq('id', clientId)
    if (input.planId) {
      await p.db.from('subscriptions').update({ plan_id: input.planId, updated_at: new Date().toISOString() }).eq('account_id', clientId)
    }
    const now = new Date().toISOString()
    const { error: insertError } = await p.db.from('partner_clients').insert({
      client_account_id: clientId,
      partner_account_id: p.partner.account_id,
      status: 'active',
      origin: 'created',
      created_by: p.ctx.userId,
      accepted_at: now,
    })
    if (insertError) {
      console.error('[api/partner/clients] link failed:', insertError.message)
      return NextResponse.json({ error: 'create_failed' }, { status: 500 })
    }

    await Promise.all([
      logPartnerActivity(p.db, {
        accountId: clientId,
        actorUserId: p.ctx.userId,
        action: 'partner_created',
        label: p.partner.display_name,
      }),
      logPartnerActivity(p.db, {
        accountId: p.partner.account_id,
        actorUserId: p.ctx.userId,
        action: 'client_added',
        label: input.businessName,
        details: { plan: input.planId, industry: input.industry },
      }),
    ])

    return NextResponse.json(
      { id: clientId, setupLink: setupLinkUrl(base, link.properties.hashed_token, 'invite') },
      { status: 201 }
    )
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
