'use server'

import { revalidatePath } from 'next/cache'
import { MESSAGE_UNITS_PER_RUPEE } from '@/lib/wallets/levels'
import { clearBillingCache } from '@/lib/billing/template-fee'
import { audit, isAdminRole, requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { FEATURE_KEYS, LIMIT_KEYS, type LimitKey, type SubscriptionStatus } from '@/lib/admin/data'
import { BRAND } from '@/lib/brand'

/**
 * Server actions for the admin panel. Every action re-runs
 * requireAdmin() with its permission, so a stale page or a forged
 * request from a non-admin, or from a session without 2-step
 * verification, is refused. Every change is written to the audit log.
 */

export type ActionResult = { ok: true; message: string } | { ok: false; message: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUSES: SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'suspended', 'cancelled']

function str(fd: FormData, key: string): string {
  const v = fd.get(key)
  return typeof v === 'string' ? v.trim() : ''
}

function intOrNull(raw: string): number | null | 'invalid' {
  const cleaned = raw.replace(/[,\s₹]/g, '')
  if (cleaned === '' || /^unlimited$/i.test(cleaned)) return null
  if (!/^\d+$/.test(cleaned)) return 'invalid'
  const n = Number(cleaned)
  return Number.isSafeInteger(n) ? n : 'invalid'
}

function accountIdFrom(fd: FormData): string {
  const id = str(fd, 'accountId')
  if (!UUID.test(id)) throw new Error('Invalid workspace id')
  return id
}

function refreshCustomer(accountId: string) {
  revalidatePath(`/admin/customers/${accountId}`)
  revalidatePath('/admin/customers')
  revalidatePath('/admin')
  revalidatePath('/admin/billing')
}

// ------------------------------------------------------------
// Customers
// ------------------------------------------------------------

export async function changePlan(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const planId = str(fd, 'planId')
  const { data: plan } = await supabaseAdmin().from('plans').select('id, name').eq('id', planId).maybeSingle()
  if (!plan) return { ok: false, message: 'Pick a plan.' }
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ plan_id: plan.id, updated_at: new Date().toISOString() })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'changed plan', accountId, { plan: plan.name })
  refreshCustomer(accountId)
  return { ok: true, message: `Moved to ${plan.name}.` }
}

export async function setStatus(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const status = str(fd, 'status') as SubscriptionStatus
  if (!STATUSES.includes(status)) return { ok: false, message: 'Unknown status.' }
  const reason = str(fd, 'reason').slice(0, 500) || null
  const now = new Date()
  const patch: Record<string, unknown> = {
    status,
    status_changed_at: now.toISOString(),
    updated_at: now.toISOString(),
    suspended_reason: status === 'suspended' ? reason : null,
  }
  if (status === 'active') {
    patch.grace_ends_at = null
    const { data: sub } = await supabaseAdmin()
      .from('subscriptions')
      .select('current_period_end')
      .eq('account_id', accountId)
      .maybeSingle()
    if (!sub?.current_period_end || new Date(sub.current_period_end) < now) {
      patch.current_period_end = new Date(now.getTime() + 30 * 86400000).toISOString()
    }
  }
  const { error } = await supabaseAdmin().from('subscriptions').update(patch).eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, `set status to ${status}`, accountId, reason ? { reason } : {})
  refreshCustomer(accountId)
  return { ok: true, message: 'Status updated.' }
}

export async function extendDays(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const days = Number(str(fd, 'days'))
  if (!Number.isInteger(days) || days < 1 || days > 365) return { ok: false, message: 'Enter 1 to 365 days.' }
  const { data: sub } = await supabaseAdmin()
    .from('subscriptions')
    .select('status, trial_ends_at, current_period_end')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!sub) return { ok: false, message: 'This workspace has no subscription.' }
  const field = sub.status === 'trialing' ? 'trial_ends_at' : 'current_period_end'
  const current = sub[field] as string | null
  const base = current && new Date(current) > new Date() ? new Date(current) : new Date()
  const next = new Date(base.getTime() + days * 86400000).toISOString()
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ [field]: next, updated_at: new Date().toISOString() })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, sub.status === 'trialing' ? 'extended trial' : 'extended billing period', accountId, { days })
  refreshCustomer(accountId)
  return { ok: true, message: `Extended by ${days} day${days === 1 ? '' : 's'}.` }
}

export async function setDiscount(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const pct = Number(str(fd, 'discount'))
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) return { ok: false, message: 'Enter 0 to 100.' }
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ discount_pct: pct, updated_at: new Date().toISOString() })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'set discount', accountId, { percent: pct })
  refreshCustomer(accountId)
  return { ok: true, message: pct ? `Discount set to ${pct}%.` : 'Discount removed.' }
}

export async function toggleCancelAtPeriodEnd(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const value = str(fd, 'value') === 'true'
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ cancel_at_period_end: value, updated_at: new Date().toISOString() })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, value ? 'set to cancel at period end' : 'removed cancel at period end', accountId)
  refreshCustomer(accountId)
  return { ok: true, message: value ? 'Will cancel at the end of the period.' : 'Will renew as normal.' }
}

export async function setLimitOverride(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const key = str(fd, 'key') as LimitKey
  if (!LIMIT_KEYS.some((k) => k.key === key)) return { ok: false, message: 'Pick a limit.' }
  const clear = str(fd, 'clear') === 'true'
  const parsed = intOrNull(str(fd, 'value'))
  if (!clear && parsed === 'invalid') return { ok: false, message: 'Enter a whole number, or leave empty for unlimited.' }
  const { data: sub } = await supabaseAdmin()
    .from('subscriptions')
    .select('limit_overrides')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!sub) return { ok: false, message: 'This workspace has no subscription.' }
  const overrides = { ...(sub.limit_overrides ?? {}) } as Record<string, number | null>
  if (clear) delete overrides[key]
  else overrides[key] = parsed as number | null
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ limit_overrides: overrides, updated_at: new Date().toISOString() })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, clear ? 'removed limit override' : 'set limit override', accountId, {
    limit: key,
    value: clear ? 'plan default' : (parsed ?? 'unlimited'),
  })
  refreshCustomer(accountId)
  return { ok: true, message: clear ? 'Back to the plan limit.' : 'Limit updated for this workspace.' }
}

export async function addNote(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('notes')
  const accountId = accountIdFrom(fd)
  const body = str(fd, 'body').slice(0, 4000)
  if (!body) return { ok: false, message: 'Write a note first.' }
  const { error } = await supabaseAdmin()
    .from('admin_notes')
    .insert({ account_id: accountId, author_id: session.user.id, author_name: session.name, body })
  if (error) return { ok: false, message: error.message }
  await audit(session, 'added a note', accountId)
  revalidatePath(`/admin/customers/${accountId}`)
  return { ok: true, message: 'Note saved.' }
}

// ------------------------------------------------------------
// Plans and settings
// ------------------------------------------------------------

export async function savePlans(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_plans')
  const db = supabaseAdmin()
  const { data: plans, error: loadError } = await db.from('plans').select('id, name').order('sort')
  if (loadError || !plans) return { ok: false, message: 'Could not load plans.' }

  const updates: { id: string; patch: Record<string, unknown> }[] = []
  for (const p of plans) {
    const price = intOrNull(str(fd, `${p.id}.price`))
    if (price === 'invalid') return { ok: false, message: `${p.name}: price must be a whole number of rupees.` }
    const limits: Record<string, number | null> = {}
    for (const { key, label } of LIMIT_KEYS) {
      const v = intOrNull(str(fd, `${p.id}.limit.${key}`))
      if (v === 'invalid') return { ok: false, message: `${p.name}: ${label} must be a number, or empty for unlimited.` }
      limits[key] = v
    }
    const features: Record<string, boolean> = {}
    for (const { key } of FEATURE_KEYS) features[key] = fd.get(`${p.id}.feature.${key}`) === 'on'
    updates.push({
      id: p.id,
      patch: { monthly_price_inr: price, limits, features, updated_at: new Date().toISOString() },
    })
  }

  const trialDays = Number(str(fd, 'trialDays'))
  const yearlyMonthsFree = Number(str(fd, 'yearlyMonthsFree'))
  if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 90) return { ok: false, message: 'Trial length must be 0 to 90 days.' }
  if (!Number.isInteger(yearlyMonthsFree) || yearlyMonthsFree < 0 || yearlyMonthsFree > 6)
    return { ok: false, message: 'Yearly discount must be 0 to 6 months.' }
  const showPrices = fd.get('showPrices') === 'on'
  if (showPrices && updates.some((u) => u.patch.monthly_price_inr === null))
    return { ok: false, message: 'Set a price for every plan before showing prices on the website.' }

  for (const u of updates) {
    const { error } = await db.from('plans').update(u.patch).eq('id', u.id)
    if (error) return { ok: false, message: error.message }
  }
  const { error } = await db
    .from('platform_settings')
    .update({ trial_days: trialDays, yearly_months_free: yearlyMonthsFree, show_prices: showPrices, updated_at: new Date().toISOString() })
    .eq('id', 1)
  if (error) return { ok: false, message: error.message }

  await audit(session, 'updated plans and limits', null, {
    prices: Object.fromEntries(updates.map((u) => [u.id, u.patch.monthly_price_inr])),
    trialDays,
    showPrices,
  })
  revalidatePath('/admin/plans')
  revalidatePath('/admin')
  return { ok: true, message: 'Plans saved.' }
}

export async function saveSettings(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_team')
  const gstin = str(fd, 'invoiceGstin').toUpperCase()
  if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return { ok: false, message: 'GSTIN should be 15 letters and numbers.' }
  const patch = {
    signups_open: fd.get('signupsOpen') === 'on',
    maintenance_mode: fd.get('maintenanceMode') === 'on',
    invoice_legal_name: str(fd, 'invoiceLegalName').slice(0, 200) || BRAND.company,
    invoice_gstin: gstin || null,
    invoice_address: str(fd, 'invoiceAddress').slice(0, 500) || null,
    invoice_prefix: (str(fd, 'invoicePrefix').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MW').slice(0, 8),
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabaseAdmin().from('platform_settings').update(patch).eq('id', 1)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'updated platform settings', null, {
    signupsOpen: patch.signups_open,
    maintenanceMode: patch.maintenance_mode,
  })
  revalidatePath('/admin/team')
  return { ok: true, message: 'Settings saved.' }
}

// ------------------------------------------------------------
// Wallets
// ------------------------------------------------------------

function decimalOrInvalid(raw: string): number | 'invalid' | null {
  const cleaned = raw.replace(/[,\s₹]/g, '')
  if (cleaned === '') return null
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return 'invalid'
  return Number(cleaned)
}

/**
 * Add to a workspace wallet. "Recharge" is a paid top-up (amount paid
 * must meet the minimum recharge); "Adjustment" is a free credit or a
 * correction and may be negative. AI wallet amounts are in credits,
 * message wallet amounts in rupees.
 */
export async function walletTopup(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('billing')
  const accountId = accountIdFrom(fd)
  const kind = str(fd, 'kind')
  if (kind !== 'ai' && kind !== 'message') return { ok: false, message: 'Pick a wallet.' }
  const entry = str(fd, 'entry') === 'adjustment' ? 'adjustment' : 'topup'
  const amount = decimalOrInvalid(str(fd, 'amount'))
  if (amount === 'invalid' || amount === null || amount === 0) {
    return { ok: false, message: kind === 'ai' ? 'Enter the credits to add.' : 'Enter the rupees to add.' }
  }
  if (entry === 'topup' && amount < 0) return { ok: false, message: 'A recharge must be positive.' }
  const paid = decimalOrInvalid(str(fd, 'paid'))
  if (paid === 'invalid' || (paid !== null && paid < 0)) return { ok: false, message: 'Amount paid is not a number.' }
  const note = str(fd, 'note').slice(0, 300)

  const db = supabaseAdmin()
  const { data: settings } = await db
    .from('platform_settings')
    .select('ai_tokens_per_credit, wallet_min_topup_inr')
    .eq('id', 1)
    .maybeSingle()
  const perCredit = settings?.ai_tokens_per_credit ?? 1000
  const minInr = settings?.wallet_min_topup_inr ?? 500
  if (entry === 'topup' && (paid ?? 0) < minInr) {
    return { ok: false, message: `A recharge needs at least ₹${minInr} paid. Use Adjustment for free credit.` }
  }
  if (entry === 'adjustment' && !note) return { ok: false, message: 'Add a note saying why.' }

  const units = kind === 'ai' ? Math.round(amount * perCredit) : Math.round(amount * MESSAGE_UNITS_PER_RUPEE)
  const { error } = await db.rpc('wallet_apply', {
    p_account_id: accountId,
    p_kind: kind,
    p_entry: entry,
    p_amount: units,
    p_paid_paise: paid === null ? null : Math.round(paid * 100),
    p_ref: 'admin',
    p_details: { note: note || null, by: session.name },
    p_actor: session.user.id,
  })
  if (error) return { ok: false, message: error.message }
  const what = kind === 'ai' ? `${amount} AI credits` : `₹${amount} to the message wallet`
  await audit(session, entry === 'topup' ? 'recharged wallet' : 'adjusted wallet', accountId, {
    wallet: kind,
    amount,
    paidInr: paid,
    note: note || null,
  })
  refreshCustomer(accountId)
  return { ok: true, message: `${entry === 'topup' ? 'Recharged' : 'Adjusted'}: ${what}.` }
}

export async function saveWalletSettings(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_plans')
  const perCredit = intOrNull(str(fd, 'tokensPerCredit'))
  const minInr = intOrNull(str(fd, 'minTopupInr'))
  const price = decimalOrInvalid(str(fd, 'creditPriceInr'))
  const fee = decimalOrInvalid(str(fd, 'messageFeePct'))
  if (perCredit === 'invalid' || perCredit === null || perCredit < 1) return { ok: false, message: 'Tokens per credit must be a whole number.' }
  if (minInr === 'invalid' || minInr === null || minInr < 1) return { ok: false, message: 'Minimum recharge must be a whole number of rupees.' }
  if (price === 'invalid' || (price !== null && price <= 0)) return { ok: false, message: 'Credit price must be more than zero, or empty.' }
  if (fee === 'invalid' || fee === null || fee < 0 || fee > 100) return { ok: false, message: 'Fee must be between 0 and 100%.' }
  const wabaIds = str(fd, 'platformWabaIds')
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (wabaIds.some((x) => !/^\d{5,20}$/.test(x))) {
    return { ok: false, message: `${BRAND.name} WhatsApp account IDs must be numbers, separated by commas.` }
  }
  const patch = {
    ai_tokens_per_credit: perCredit,
    wallet_min_topup_inr: minInr,
    ai_credit_price_paise: price === null ? null : Math.round(price * 100),
    message_fee_pct: fee,
    message_wallet_enforced: fd.get('enforceMessageWallet') === 'on',
    platform_waba_ids: wabaIds,
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabaseAdmin().from('platform_settings').update(patch).eq('id', 1)
  if (error) return { ok: false, message: error.message }
  clearBillingCache()
  await audit(session, 'updated wallet settings', null, {
    tokensPerCredit: perCredit,
    minTopupInr: minInr,
    creditPriceInr: price,
    messageFeePct: fee,
    enforceMessageWallet: patch.message_wallet_enforced,
    platformWabaIds: wabaIds,
  })
  revalidatePath('/admin/plans')
  return { ok: true, message: 'Wallet settings saved.' }
}

const RATE_CATEGORIES = ['marketing', 'utility', 'authentication'] as const

/**
 * Save Meta's rate card. Each row is a dialling prefix (91 = India)
 * with a rate per category in rupees; a blank new row is ignored and
 * a row with every rate blank is removed.
 */
export async function saveMetaRates(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_plans')
  const prefixes = fd.getAll('prefix').map((v) => String(v).trim())
  const countries = fd.getAll('country').map((v) => String(v).trim())
  const upserts: { dial_prefix: string; country: string; category: string; rate_inr: number }[] = []
  const removals: { dial_prefix: string; category: string }[] = []
  const seen = new Set<string>()
  for (let i = 0; i < prefixes.length; i++) {
    const prefix = prefixes[i].replace(/^\+/, '')
    const country = countries[i] || ''
    const values = RATE_CATEGORIES.map((c) => String(fd.getAll(`rate_${c}`)[i] ?? '').trim())
    if (!prefix && values.every((v) => !v)) continue
    if (!/^\d{1,4}$/.test(prefix)) return { ok: false, message: `"${prefix || '(blank)'}" is not a dialling code like 91.` }
    if (seen.has(prefix)) return { ok: false, message: `Dialling code ${prefix} is listed twice.` }
    seen.add(prefix)
    if (!country) return { ok: false, message: `Add a country name for +${prefix}.` }
    for (let j = 0; j < RATE_CATEGORIES.length; j++) {
      const raw = values[j]
      if (!raw) {
        removals.push({ dial_prefix: prefix, category: RATE_CATEGORIES[j] })
        continue
      }
      const n = Number(raw)
      if (!Number.isFinite(n) || n < 0 || n > 1000) {
        return { ok: false, message: `The ${RATE_CATEGORIES[j]} rate for +${prefix} is not a valid amount.` }
      }
      upserts.push({ dial_prefix: prefix, country, category: RATE_CATEGORIES[j], rate_inr: n })
    }
  }
  const db = supabaseAdmin()
  if (upserts.length) {
    const { error } = await db
      .from('meta_rates')
      .upsert(upserts.map((u) => ({ ...u, updated_at: new Date().toISOString() })), {
        onConflict: 'dial_prefix,category',
      })
    if (error) return { ok: false, message: error.message }
  }
  for (const r of removals) {
    await db.from('meta_rates').delete().eq('dial_prefix', r.dial_prefix).eq('category', r.category)
  }
  // Rows removed from the form entirely.
  const { data: existing } = await db.from('meta_rates').select('dial_prefix')
  const gone = [...new Set((existing ?? []).map((r) => r.dial_prefix))].filter((p) => !seen.has(p))
  for (const p of gone) await db.from('meta_rates').delete().eq('dial_prefix', p)
  clearBillingCache()
  await audit(session, 'updated Meta rate card', null, { countries: [...seen], removed: gone })
  revalidatePath('/admin/plans')
  return { ok: true, message: 'Rate card saved.' }
}

/** Mark a workspace as Metawox's own: no fees, may use Metawox numbers. */
export async function setInternalWorkspace(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const internal = str(fd, 'internal') === 'true'
  const { error } = await supabaseAdmin()
    .from('subscriptions')
    .update({ is_internal: internal })
    .eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, internal ? 'marked workspace internal' : 'marked workspace as customer', accountId, {})
  refreshCustomer(accountId)
  return { ok: true, message: internal ? `Marked as a ${BRAND.name} team workspace.` : 'Marked as a customer workspace.' }
}

// ------------------------------------------------------------
// Partners (roadmap #37)
// ------------------------------------------------------------

/** Make a workspace a partner, or change its partner details. */
export async function savePartner(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const displayName = str(fd, 'displayName').slice(0, 80)
  if (!displayName) return { ok: false, message: 'Enter the partner name customers will see.' }
  const discount = intOrNull(str(fd, 'discount'))
  if (discount === 'invalid' || (discount !== null && discount > 90)) return { ok: false, message: 'Discount must be 0 to 90.' }
  const maxClients = intOrNull(str(fd, 'maxClients'))
  if (maxClients === 'invalid' || maxClients === null || maxClients < 1 || maxClients > 1000) {
    return { ok: false, message: 'Client limit must be 1 to 1000.' }
  }
  const email = str(fd, 'contactEmail').slice(0, 200) || null
  const phone = str(fd, 'contactPhone').slice(0, 30) || null

  const db = supabaseAdmin()
  const { data: existing } = await db.from('partners').select('account_id').eq('account_id', accountId).maybeSingle()
  const row = {
    display_name: displayName,
    discount_pct: discount ?? 0,
    max_clients: maxClients,
    contact_email: email,
    contact_phone: phone,
  }
  const { error } = existing
    ? await db.from('partners').update(row).eq('account_id', accountId)
    : await db.from('partners').insert({ account_id: accountId, ...row })
  if (error) {
    if (/partner's client/.test(error.message)) {
      return { ok: false, message: 'This workspace is managed by a partner. Remove that link first.' }
    }
    return { ok: false, message: error.message }
  }
  await audit(session, existing ? 'updated partner' : 'made partner', accountId, { displayName, discount: discount ?? 0, maxClients })
  refreshCustomer(accountId)
  return { ok: true, message: existing ? 'Partner details saved.' : `${displayName} is now a partner. They see Clients in their sidebar.` }
}

/** Pause or resume a partner. Paused partners can't open the hub; their clients keep working. */
export async function setPartnerStatus(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const status = str(fd, 'status') === 'paused' ? 'paused' : 'active'
  const { error } = await supabaseAdmin().from('partners').update({ status }).eq('account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, status === 'paused' ? 'paused partner' : 'resumed partner', accountId, {})
  refreshCustomer(accountId)
  return { ok: true, message: status === 'paused' ? 'Partner paused.' : 'Partner resumed.' }
}

/** End a partner-client link from the admin side. The client's workspace is untouched. */
export async function removePartnerClient(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const { data: link } = await supabaseAdmin()
    .from('partner_clients')
    .select('partner_account_id')
    .eq('client_account_id', accountId)
    .maybeSingle()
  if (!link) return { ok: false, message: 'This workspace has no partner.' }
  const { error } = await supabaseAdmin().from('partner_clients').delete().eq('client_account_id', accountId)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'removed partner link', accountId, { partner: link.partner_account_id })
  refreshCustomer(accountId)
  refreshCustomer(link.partner_account_id as string)
  return { ok: true, message: 'Partner link removed.' }
}

// ------------------------------------------------------------
// Admin team
// ------------------------------------------------------------

export async function addAdmin(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_team')
  const email = str(fd, 'email').toLowerCase()
  const role = str(fd, 'role')
  if (!isAdminRole(role)) return { ok: false, message: 'Pick a role.' }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, message: 'Enter an email address.' }
  const { data: profile } = await supabaseAdmin()
    .from('profiles')
    .select('user_id, full_name')
    .ilike('email', email)
    .maybeSingle()
  if (!profile) return { ok: false, message: `No ${BRAND.name} account uses that email. Ask them to sign up at ${BRAND.domain} first.` }
  const { error } = await supabaseAdmin()
    .from('platform_admins')
    .upsert({ user_id: profile.user_id, role, invited_by: session.user.id })
  if (error) return { ok: false, message: error.message }
  await audit(session, 'added admin', null, { email, role })
  revalidatePath('/admin/team')
  return { ok: true, message: `${profile.full_name || email} can now sign in at ${BRAND.domain}/admin.` }
}

async function superAdminCount(): Promise<number> {
  const { count } = await supabaseAdmin()
    .from('platform_admins')
    .select('user_id', { count: 'exact', head: true })
    .eq('role', 'super_admin')
  return count ?? 0
}

export async function updateAdminRole(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_team')
  const userId = str(fd, 'userId')
  const role = str(fd, 'role')
  if (!UUID.test(userId) || !isAdminRole(role)) return { ok: false, message: 'Pick a role.' }
  if (userId === session.user.id && role !== 'super_admin' && (await superAdminCount()) <= 1)
    return { ok: false, message: 'You are the only super admin. Add another before changing your role.' }
  const { error } = await supabaseAdmin().from('platform_admins').update({ role }).eq('user_id', userId)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'changed admin role', null, { userId, role })
  revalidatePath('/admin/team')
  return { ok: true, message: 'Role updated.' }
}

export async function removeAdmin(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_team')
  const userId = str(fd, 'userId')
  if (!UUID.test(userId)) return { ok: false, message: 'Unknown admin.' }
  if (userId === session.user.id) return { ok: false, message: 'You cannot remove yourself.' }
  const { error } = await supabaseAdmin().from('platform_admins').delete().eq('user_id', userId)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'removed admin', null, { userId })
  revalidatePath('/admin/team')
  return { ok: true, message: 'Admin removed.' }
}

export async function resetAdminTwoFactor(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_team')
  const userId = str(fd, 'userId')
  if (!UUID.test(userId)) return { ok: false, message: 'Unknown admin.' }
  if (userId === session.user.id) return { ok: false, message: 'Another super admin has to reset yours.' }
  const { data: isAdmin } = await supabaseAdmin().from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle()
  if (!isAdmin) return { ok: false, message: 'That person is not an admin.' }
  const { data, error } = await supabaseAdmin().auth.admin.mfa.listFactors({ userId })
  if (error) return { ok: false, message: error.message }
  for (const f of data?.factors ?? []) {
    const { error: delError } = await supabaseAdmin().auth.admin.mfa.deleteFactor({ id: f.id, userId })
    if (delError) return { ok: false, message: delError.message }
  }
  await audit(session, 'reset admin 2-step verification', null, { userId })
  revalidatePath('/admin/team')
  return { ok: true, message: 'Reset. They will scan a new QR code at their next sign-in.' }
}

// ------------------------------------------------------------
// Announcements
// ------------------------------------------------------------

export async function createAnnouncement(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('announce')
  const title = str(fd, 'title').slice(0, 120)
  const body = str(fd, 'body').slice(0, 1000)
  const audience = str(fd, 'audience')
  const startsRaw = str(fd, 'startsAt')
  const endsRaw = str(fd, 'endsAt')
  if (!title || !body) return { ok: false, message: 'Add a title and a message.' }
  if (!['all', 'paying', 'trial'].includes(audience)) return { ok: false, message: 'Pick who sees it.' }
  // datetime-local values are in India time.
  const toIso = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null)
  const startsAt = toIso(startsRaw) ?? new Date().toISOString()
  const endsAt = toIso(endsRaw)
  if (endsAt && endsAt <= startsAt) return { ok: false, message: 'The end must be after the start.' }
  const { error } = await supabaseAdmin().from('announcements').insert({
    title, body, audience, starts_at: startsAt, ends_at: endsAt, created_by: session.user.id, created_by_name: session.name,
  })
  if (error) return { ok: false, message: error.message }
  await audit(session, 'created announcement', null, { title, audience })
  revalidatePath('/admin/announcements')
  return { ok: true, message: 'Announcement scheduled.' }
}

export async function endAnnouncement(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('announce')
  const id = str(fd, 'id')
  if (!UUID.test(id)) return { ok: false, message: 'Unknown announcement.' }
  const { data: row } = await supabaseAdmin().from('announcements').select('starts_at').eq('id', id).maybeSingle()
  if (!row) return { ok: false, message: 'Unknown announcement.' }
  const now = new Date()
  const ends = new Date(row.starts_at) >= now ? new Date(new Date(row.starts_at).getTime() + 1000) : now
  const { error } = await supabaseAdmin().from('announcements').update({ ends_at: ends.toISOString() }).eq('id', id)
  if (error) return { ok: false, message: error.message }
  await audit(session, 'ended announcement', null, { id })
  revalidatePath('/admin/announcements')
  return { ok: true, message: 'Announcement ended.' }
}

// ------------------------------------------------------------
// AI controls set by the platform (roadmap #80)
// ------------------------------------------------------------

/**
 * Turn AI off for a workspace, or set a monthly AI limit it can't raise
 * itself. Both apply to every AI use, including the workspace's own key.
 */
export async function saveAiPlatformControls(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const session = await requireAdmin('manage_customers')
  const accountId = accountIdFrom(fd)
  const blocked = str(fd, 'blocked') === 'on'
  const ownKeys = str(fd, 'ownKeys') === 'on'
  const cap = intOrNull(str(fd, 'cap'))
  if (cap === 'invalid' || (cap !== null && cap < 1)) return { ok: false, message: 'The monthly limit must be a whole number of credits, or empty.' }
  const note = str(fd, 'note').slice(0, 300) || null
  if (blocked && !note) return { ok: false, message: 'Add a note saying why AI is turned off (the workspace sees it).' }

  const db = supabaseAdmin()
  const { data: before } = await db
    .from('ai_controls')
    .select('platform_blocked, platform_cap_credits, platform_note, own_keys_allowed')
    .eq('account_id', accountId)
    .maybeSingle()
  const capChanged = (before?.platform_cap_credits ?? null) !== cap
  const { error } = await db.from('ai_controls').upsert(
    {
      account_id: accountId,
      platform_blocked: blocked,
      platform_cap_credits: cap,
      platform_note: note,
      own_keys_allowed: ownKeys,
      platform_updated_at: new Date().toISOString(),
      ...(capChanged ? { alert_period: null, alert_level: 0 } : {}),
    },
    { onConflict: 'account_id' },
  )
  if (error) return { ok: false, message: error.message }
  await audit(session, 'changed AI limits', accountId, {
    before: before ?? null,
    after: { platform_blocked: blocked, platform_cap_credits: cap, platform_note: note, own_keys_allowed: ownKeys },
  })
  refreshCustomer(accountId)
  const ownKeysNote =
    (before?.own_keys_allowed ?? false) === ownKeys ? '' : ownKeys ? ' Own AI keys allowed.' : ' Own AI keys turned off.'
  return { ok: true, message: `${blocked ? 'AI turned off for this workspace.' : 'AI limits saved.'}${ownKeysNote}` }
}
