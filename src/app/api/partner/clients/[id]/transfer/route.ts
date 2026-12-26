// /api/partner/clients/[id]/transfer — move credit from the partner's
// own message or AI wallet to a client's (roadmap #37). Both ledgers
// record it, in one database transaction (partner_transfer).

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { loadWalletSettings } from '@/lib/wallets/server'
import { parseTransfer } from '@/lib/partners/input'
import { logPartnerActivity, partnerErrorResponse, requireClient, requirePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const p = await requirePartner()
    const limit = checkRateLimit(`partner:transfer:${p.partner.account_id}`, { limit: 30, windowMs: 10 * 60_000 })
    if (!limit.success) return rateLimitResponse(limit)
    const client = await requireClient(p, id, { active: true })

    const settings = await loadWalletSettings(p.db)
    const parsed = parseTransfer(await request.json().catch(() => null), settings.tokensPerCredit)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const t = parsed.value

    const { data, error } = await p.db.rpc('partner_transfer', {
      p_partner: p.partner.account_id,
      p_client: id,
      p_kind: t.kind,
      p_amount: t.units,
      p_actor: p.ctx.userId,
      p_note: t.note,
    })
    if (error) {
      if (error.hint === 'insufficient_balance' || /insufficient balance/i.test(error.message)) {
        return NextResponse.json({ error: 'insufficient_balance' }, { status: 409 })
      }
      console.error('[api/partner/transfer] failed:', error.message)
      return NextResponse.json({ error: 'transfer_failed' }, { status: 500 })
    }
    const row = (Array.isArray(data) ? data[0] : data) as { partner_balance: number; client_balance: number } | null

    const amountText = t.kind === 'ai' ? `${t.amount} AI credits` : `₹${t.amount}`
    await Promise.all([
      logPartnerActivity(p.db, {
        accountId: id,
        actorUserId: p.ctx.userId,
        action: 'partner_recharged',
        label: p.partner.display_name,
        details: { wallet: t.kind, amount: amountText, note: t.note },
      }),
      logPartnerActivity(p.db, {
        accountId: p.partner.account_id,
        actorUserId: p.ctx.userId,
        action: 'client_recharged',
        label: client.name,
        details: { wallet: t.kind, amount: amountText, note: t.note },
      }),
    ])

    return NextResponse.json({
      partnerBalance: Number(row?.partner_balance ?? 0),
      clientBalance: Number(row?.client_balance ?? 0),
    })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
