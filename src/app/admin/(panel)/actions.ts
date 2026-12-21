'use server'

import { revalidatePath } from 'next/cache'
import { audit, isAdminRole, requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { FEATURE_KEYS, LIMIT_KEYS, type LimitKey, type SubscriptionStatus } from '@/lib/admin/data'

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
    invoice_legal_name: str(fd, 'invoiceLegalName').slice(0, 200) || 'Growwlisting',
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
  if (!profile) return { ok: false, message: 'No Metawox account uses that email. Ask them to sign up at metawox.com first.' }
  const { error } = await supabaseAdmin()
    .from('platform_admins')
    .upsert({ user_id: profile.user_id, role, invited_by: session.user.id })
  if (error) return { ok: false, message: error.message }
  await audit(session, 'added admin', null, { email, role })
  revalidatePath('/admin/team')
  return { ok: true, message: `${profile.full_name || email} can now sign in at metawox.com/admin.` }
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
