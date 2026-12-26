// Partner hub (roadmap #37): server helpers shared by the /api/partner
// routes. Every route resolves the caller with requirePartner() first;
// cross-workspace reads and writes then use the service-role client,
// always filtered to this partner's own clients.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

import { requireRole, type AccountContext } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'

export interface PartnerRow {
  account_id: string
  display_name: string
  contact_email: string | null
  contact_phone: string | null
  discount_pct: number
  max_clients: number
  status: 'active' | 'paused'
}

export interface PartnerContext {
  ctx: AccountContext
  partner: PartnerRow
  db: SupabaseClient
}

/** A partner-hub failure the UI translates by code. */
export class PartnerError extends Error {
  constructor(
    readonly code: string,
    readonly status: number
  ) {
    super(code)
    this.name = 'PartnerError'
  }
}

/** Owner or admin of an active partner workspace. */
export async function requirePartner(): Promise<PartnerContext> {
  const ctx = await requireRole('admin')
  const db = supabaseAdmin()
  const { data } = await db
    .from('partners')
    .select('account_id, display_name, contact_email, contact_phone, discount_pct, max_clients, status')
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (!data) throw new PartnerError('not_partner', 403)
  if (data.status !== 'active') throw new PartnerError('partner_paused', 403)
  return { ctx, partner: data as PartnerRow, db }
}

/** The link between this partner and a client, or a 404. */
export async function requireClient(
  p: PartnerContext,
  clientId: string,
  opts: { active?: boolean } = {}
): Promise<{ status: 'pending' | 'active'; origin: 'created' | 'linked'; name: string; ownerUserId: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new PartnerError('not_found', 404)
  const { data } = await p.db
    .from('partner_clients')
    .select('status, origin, accounts:client_account_id(name, owner_user_id)')
    .eq('client_account_id', clientId)
    .eq('partner_account_id', p.partner.account_id)
    .maybeSingle()
  if (!data) throw new PartnerError('not_found', 404)
  if (opts.active && data.status !== 'active') throw new PartnerError('not_approved', 409)
  const acct = (Array.isArray(data.accounts) ? data.accounts[0] : data.accounts) as { name: string; owner_user_id: string } | null
  return { status: data.status, origin: data.origin, name: acct?.name ?? '', ownerUserId: acct?.owner_user_id ?? '' }
}

export function partnerErrorResponse(err: unknown, fallback: (e: unknown) => NextResponse): NextResponse {
  if (err instanceof PartnerError) return NextResponse.json({ error: err.code }, { status: err.status })
  return fallback(err)
}

/**
 * One line in a workspace's activity log. Partner actions are written
 * to both sides: the client's log names the partner, the partner's log
 * names the client.
 */
export async function logPartnerActivity(
  db: SupabaseClient,
  row: { accountId: string; actorUserId: string | null; action: string; label: string; details?: Record<string, unknown> }
): Promise<void> {
  const { error } = await db.from('activity_log').insert({
    account_id: row.accountId,
    actor_user_id: row.actorUserId,
    action: row.action,
    entity_type: 'partner',
    entity_label: row.label.slice(0, 120),
    details: row.details ?? {},
  })
  if (error) console.error('[partners] activity log failed:', error.message)
}

export async function loadPlanIds(db: SupabaseClient): Promise<{ id: string; name: string; monthly_price_inr: number | null }[]> {
  const { data } = await db.from('plans').select('id, name, monthly_price_inr, sort').order('sort')
  return (data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, monthly_price_inr: (p.monthly_price_inr as number | null) ?? null }))
}
