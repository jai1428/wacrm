import { supabaseAdmin } from '@/lib/ai/admin-client'
import { BRAND } from '@/lib/brand'

/** Data loaders for the admin panel. Call only after requireAdmin(). */

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled'

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: 'Trial',
  active: 'Paying',
  past_due: 'Past due',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
}

export const LIMIT_KEYS = [
  { key: 'seats', label: 'Team members', help: 'Seats, including the owner' },
  { key: 'contacts', label: 'Contacts', help: 'Stored in the CRM' },
  { key: 'broadcast_messages_per_month', label: 'Broadcast messages a month', help: `Template messages sent from ${BRAND.name}` },
  { key: 'automations', label: 'Automations', help: 'Active at the same time' },
  { key: 'flows', label: 'Chat flows', help: 'Published flows' },
  { key: 'ai_credits_per_month', label: 'AI credits a month', help: `Included ${BRAND.name} AI credits; reset monthly (1 credit = 1,000 tokens)` },
] as const

export const FEATURE_KEYS = [
  { key: 'pipelines', label: 'Sales pipelines and deals' },
  { key: 'api_access', label: 'API keys and webhooks' },
  { key: 'priority_support', label: 'Priority support and onboarding call' },
] as const

export type LimitKey = (typeof LIMIT_KEYS)[number]['key']
export type FeatureKey = (typeof FEATURE_KEYS)[number]['key']

export interface Plan {
  id: string
  name: string
  sort: number
  isRecommended: boolean
  monthlyPriceInr: number | null
  limits: Partial<Record<LimitKey, number | null>>
  features: Partial<Record<FeatureKey, boolean>>
  razorpayPlanId: string | null
}

export interface PlatformSettings {
  showPrices: boolean
  trialDays: number
  trialPlanId: string
  yearlyMonthsFree: number
  signupsOpen: boolean
  maintenanceMode: boolean
  invoiceLegalName: string
  invoiceGstin: string | null
  invoiceAddress: string | null
  invoicePrefix: string
}

export interface Subscription {
  planId: string
  status: SubscriptionStatus
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  graceEndsAt: string | null
  discountPct: number
  limitOverrides: Partial<Record<LimitKey, number | null>>
  suspendedReason: string | null
  razorpaySubscriptionId: string | null
  statusChangedAt: string
}

export interface Workspace {
  id: string
  name: string
  createdAt: string
  ownerUserId: string
  ownerName: string | null
  ownerEmail: string | null
  members: number
  contacts: number
  messagesSent30d: number
  lastInboundAt: string | null
  waStatus: 'connected' | 'disconnected' | null
  waPhoneNumberId: string | null
  waRegisteredAt: string | null
  sub: Subscription | null
}

interface PlanRow {
  id: string; name: string; sort: number; is_recommended: boolean; monthly_price_inr: number | null
  limits: Plan['limits']; features: Plan['features']; razorpay_plan_id: string | null
}

export async function loadPlans(): Promise<Plan[]> {
  const { data, error } = await supabaseAdmin().from('plans').select('*').order('sort')
  if (error) throw new Error(`Could not load plans: ${error.message}`)
  return (data as PlanRow[]).map((p) => ({
    id: p.id,
    name: p.name,
    sort: p.sort,
    isRecommended: p.is_recommended,
    monthlyPriceInr: p.monthly_price_inr,
    limits: p.limits ?? {},
    features: p.features ?? {},
    razorpayPlanId: p.razorpay_plan_id,
  }))
}

export async function loadSettings(): Promise<PlatformSettings> {
  const { data, error } = await supabaseAdmin().from('platform_settings').select('*').eq('id', 1).single()
  if (error) throw new Error(`Could not load settings: ${error.message}`)
  return {
    showPrices: data.show_prices,
    trialDays: data.trial_days,
    trialPlanId: data.trial_plan_id,
    yearlyMonthsFree: data.yearly_months_free,
    signupsOpen: data.signups_open,
    maintenanceMode: data.maintenance_mode,
    invoiceLegalName: data.invoice_legal_name,
    invoiceGstin: data.invoice_gstin,
    invoiceAddress: data.invoice_address,
    invoicePrefix: data.invoice_prefix,
  }
}

interface SubRow {
  account_id: string; plan_id: string; status: SubscriptionStatus; trial_ends_at: string | null
  current_period_end: string | null; cancel_at_period_end: boolean; grace_ends_at: string | null
  discount_pct: number; limit_overrides: Subscription['limitOverrides']; suspended_reason: string | null
  razorpay_subscription_id: string | null; status_changed_at: string
}

function toSubscription(r: SubRow): Subscription {
  return {
    planId: r.plan_id,
    status: r.status,
    trialEndsAt: r.trial_ends_at,
    currentPeriodEnd: r.current_period_end,
    cancelAtPeriodEnd: r.cancel_at_period_end,
    graceEndsAt: r.grace_ends_at,
    discountPct: r.discount_pct,
    limitOverrides: r.limit_overrides ?? {},
    suspendedReason: r.suspended_reason,
    razorpaySubscriptionId: r.razorpay_subscription_id,
    statusChangedAt: r.status_changed_at,
  }
}

interface StatsRow {
  account_id: string; name: string; created_at: string; owner_user_id: string
  owner_name: string | null; owner_email: string | null; member_count: number; contact_count: number
  messages_sent_30d: number; last_inbound_at: string | null; wa_status: 'connected' | 'disconnected' | null
  wa_phone_number_id: string | null; wa_registered_at: string | null
}

/** Every workspace with its subscription and usage, newest first. */
export async function loadWorkspaces(): Promise<Workspace[]> {
  const db = supabaseAdmin()
  const [stats, subs] = await Promise.all([
    db.rpc('admin_workspace_stats'),
    db.from('subscriptions').select('*'),
  ])
  if (stats.error) throw new Error(`Could not load workspaces: ${stats.error.message}`)
  if (subs.error) throw new Error(`Could not load subscriptions: ${subs.error.message}`)
  const byAccount = new Map((subs.data as SubRow[]).map((s) => [s.account_id, toSubscription(s)]))
  return (stats.data as StatsRow[])
    .map((r) => ({
      id: r.account_id,
      name: r.name,
      createdAt: r.created_at,
      ownerUserId: r.owner_user_id,
      ownerName: r.owner_name,
      ownerEmail: r.owner_email,
      members: Number(r.member_count),
      contacts: Number(r.contact_count),
      messagesSent30d: Number(r.messages_sent_30d),
      lastInboundAt: r.last_inbound_at,
      waStatus: r.wa_status,
      waPhoneNumberId: r.wa_phone_number_id,
      waRegisteredAt: r.wa_registered_at,
      sub: byAccount.get(r.account_id) ?? null,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function loadWorkspace(id: string): Promise<Workspace | null> {
  const all = await loadWorkspaces()
  return all.find((w) => w.id === id) ?? null
}

/** The limit that applies to a workspace: its override, else the plan's. */
export function effectiveLimit(w: Workspace, plan: Plan | undefined, key: LimitKey): number | null | undefined {
  const overrides = w.sub?.limitOverrides ?? {}
  if (key in overrides) return overrides[key]
  return plan?.limits[key]
}

export function formatInr(n: number): string {
  return `₹${n.toLocaleString('en-IN')}`
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-IN')
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  })
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'Never'
  const mins = Math.round((now - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export function daysUntil(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null
  return Math.ceil((new Date(iso).getTime() - now) / 86400000)
}

/** The date that matters for the Renews or ends column. */
export function renewalText(sub: Subscription | null, now = Date.now()): string {
  if (!sub) return 'No subscription'
  switch (sub.status) {
    case 'trialing': {
      const d = daysUntil(sub.trialEndsAt, now)
      if (d === null) return 'Trial'
      return d < 0 ? `Trial ended ${formatDate(sub.trialEndsAt)}` : `Trial ends ${formatDate(sub.trialEndsAt)}`
    }
    case 'active':
      return sub.cancelAtPeriodEnd ? `Ends ${formatDate(sub.currentPeriodEnd)}` : `Renews ${formatDate(sub.currentPeriodEnd)}`
    case 'past_due':
      return sub.graceEndsAt ? `Grace ends ${formatDate(sub.graceEndsAt)}` : 'Payment failed'
    case 'suspended':
      return `Suspended ${formatDate(sub.statusChangedAt)}`
    case 'cancelled':
      return `Cancelled ${formatDate(sub.statusChangedAt)}`
  }
}

/** The time this request is being rendered, for server components. */
export function requestTime(): number {
  return Date.now()
}
