// /api/partner — everything the partner hub page shows (roadmap #37):
// the partner's details, its own wallets, its clients and the plans it
// can put them on. Owners and admins of an active partner workspace.

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { loadWalletSettings, loadWallets } from '@/lib/wallets/server'
import { loadPlanIds, partnerErrorResponse, requirePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

interface StatsRow {
  account_id: string
  name: string
  status: 'pending' | 'active'
  origin: 'created' | 'linked'
  monthly_price_inr: number | null
  notes: string | null
  linked_at: string
  accepted_at: string | null
  owner_name: string | null
  owner_email: string | null
  owner_signed_in: boolean | null
  plan_id: string | null
  sub_status: string | null
  trial_ends_at: string | null
  member_count: number | null
  contact_count: number | null
  messages_sent_30d: number | null
  last_inbound_at: string | null
  wa_connected: boolean | null
  message_balance: number | null
  ai_balance: number | null
}

/** Requests and pending links older than this lapse. */
const REQUEST_DAYS = 30

export async function GET() {
  try {
    const p = await requirePartner()
    const cutoff = new Date(Date.now() - REQUEST_DAYS * 86_400_000).toISOString()
    await Promise.all([
      p.db.from('partner_requests').delete().eq('partner_account_id', p.partner.account_id).lt('created_at', cutoff),
      p.db
        .from('partner_clients')
        .delete()
        .eq('partner_account_id', p.partner.account_id)
        .eq('status', 'pending')
        .lt('created_at', cutoff),
    ])
    const [stats, plans, wallets, settings, requests] = await Promise.all([
      p.db.rpc('partner_client_stats', { p_partner: p.partner.account_id }),
      loadPlanIds(p.db),
      loadWallets(p.db, p.partner.account_id),
      loadWalletSettings(p.db),
      p.db
        .from('partner_requests')
        .select('email, created_at')
        .eq('partner_account_id', p.partner.account_id)
        .order('created_at', { ascending: false }),
    ])
    if (stats.error) {
      console.error('[api/partner] stats failed:', stats.error.message)
      return NextResponse.json({ error: 'load_failed' }, { status: 500 })
    }
    const clients = ((stats.data ?? []) as StatsRow[]).map((r) => ({
      id: r.account_id,
      name: r.name,
      status: r.status,
      origin: r.origin,
      monthlyPriceInr: r.monthly_price_inr,
      notes: r.notes,
      linkedAt: r.linked_at,
      acceptedAt: r.accepted_at,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      ownerSignedIn: Boolean(r.owner_signed_in),
      planId: r.plan_id,
      subStatus: r.sub_status,
      trialEndsAt: r.trial_ends_at,
      members: r.member_count == null ? null : Number(r.member_count),
      contacts: r.contact_count == null ? null : Number(r.contact_count),
      messagesSent30d: r.messages_sent_30d == null ? null : Number(r.messages_sent_30d),
      lastInboundAt: r.last_inbound_at,
      whatsappConnected: r.wa_connected,
      messageBalance: r.message_balance == null ? null : Number(r.message_balance),
      aiBalance: r.ai_balance == null ? null : Number(r.ai_balance),
    }))
    return NextResponse.json({
      partner: {
        name: p.partner.display_name,
        discountPct: p.partner.discount_pct,
        maxClients: p.partner.max_clients,
      },
      wallets: { message: wallets.message.balance, ai: wallets.ai.balance },
      tokensPerCredit: settings.tokensPerCredit,
      plans: plans.map((pl) => ({ id: pl.id, name: pl.name, monthlyPriceInr: pl.monthly_price_inr })),
      clients,
      requests: (requests.data ?? []).map((r) => ({ email: r.email as string, sentAt: r.created_at as string })),
    })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
