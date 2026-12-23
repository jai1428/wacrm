import type { SupabaseClient } from '@supabase/supabase-js'
import { MESSAGE_UNITS_PER_RUPEE } from '@/lib/wallets/levels'

/**
 * The Metawox fee on template messages.
 *
 * Meta bills the customer's own WhatsApp Business account for each
 * delivered template. Metawox adds a fee of `message_fee_pct` of
 * Meta's rate, taken from the workspace's message wallet once per
 * delivered billable template (Meta's status webhook says which are
 * billable and their category). Rates come from `meta_rates`, matched
 * on the longest dialling prefix of the recipient's number.
 */

export type BillableCategory = 'marketing' | 'utility' | 'authentication'

export interface MetaRate {
  dial_prefix: string
  country: string
  category: BillableCategory
  rate_inr: number
}

export interface BillingSettings {
  feePct: number
  enforced: boolean
  platformWabaIds: string[]
}

const CACHE_MS = 60_000
let ratesCache: { at: number; rows: MetaRate[] } | null = null
let settingsCache: { at: number; value: BillingSettings } | null = null

/** Meta's category on a status webhook, as one of ours, or null when not billable. */
export function toBillableCategory(category: string | undefined | null): BillableCategory | null {
  switch ((category ?? '').toLowerCase()) {
    case 'marketing':
    case 'marketing_lite':
      return 'marketing'
    case 'utility':
      return 'utility'
    case 'authentication':
    case 'authentication_international':
      return 'authentication'
    default:
      return null
  }
}

/** The rate for a recipient: longest matching dialling prefix, then category. */
export function findRate(
  rates: MetaRate[],
  recipientDigits: string,
  category: BillableCategory,
): MetaRate | null {
  const digits = recipientDigits.replace(/\D/g, '')
  let best: MetaRate | null = null
  for (const r of rates) {
    if (r.category !== category) continue
    if (!digits.startsWith(r.dial_prefix)) continue
    if (!best || r.dial_prefix.length > best.dial_prefix.length) best = r
  }
  return best
}

/** Fee in message-wallet units (1/100 paise), rounded to the nearest unit. */
export function feeUnits(rateInr: number, feePct: number): number {
  return Math.round(((rateInr * feePct) / 100) * MESSAGE_UNITS_PER_RUPEE)
}

export async function loadRates(db: SupabaseClient): Promise<MetaRate[]> {
  if (ratesCache && Date.now() - ratesCache.at < CACHE_MS) return ratesCache.rows
  const { data, error } = await db
    .from('meta_rates')
    .select('dial_prefix, country, category, rate_inr')
  if (error) throw error
  const rows = (data ?? []).map((r) => ({ ...r, rate_inr: Number(r.rate_inr) })) as MetaRate[]
  ratesCache = { at: Date.now(), rows }
  return rows
}

export async function loadBillingSettings(db: SupabaseClient): Promise<BillingSettings> {
  if (settingsCache && Date.now() - settingsCache.at < CACHE_MS) return settingsCache.value
  const { data, error } = await db
    .from('platform_settings')
    .select('message_fee_pct, message_wallet_enforced, platform_waba_ids')
    .eq('id', 1)
    .maybeSingle()
  if (error) throw error
  const value: BillingSettings = {
    feePct: Number(data?.message_fee_pct ?? 10),
    enforced: Boolean(data?.message_wallet_enforced),
    platformWabaIds: (data?.platform_waba_ids as string[] | null) ?? [],
  }
  settingsCache = { at: Date.now(), value }
  return value
}

/** Forget cached rates and settings, after an admin edits them. */
export function clearBillingCache(): void {
  ratesCache = null
  settingsCache = null
}

export async function isInternalWorkspace(db: SupabaseClient, accountId: string): Promise<boolean> {
  const { data } = await db
    .from('subscriptions')
    .select('is_internal')
    .eq('account_id', accountId)
    .maybeSingle()
  return Boolean(data?.is_internal)
}

export interface ChargeTemplateFeeArgs {
  accountId: string
  wamid: string
  recipient: string
  /** Meta's pricing.category from the status webhook. */
  category: string | undefined
}

/**
 * Take the Metawox fee for one delivered template. Charged once per
 * message (a unique index on the ledger drops repeats). Skipped for
 * internal workspaces, for countries with no rate, and, while the
 * wallet switch is off, for wallets never recharged. Never throws.
 */
export async function chargeTemplateFee(
  db: SupabaseClient,
  args: ChargeTemplateFeeArgs,
): Promise<'charged' | 'skipped' | 'duplicate' | 'error'> {
  try {
    const category = toBillableCategory(args.category)
    if (!category) return 'skipped'
    const [settings, rates, internal] = await Promise.all([
      loadBillingSettings(db),
      loadRates(db),
      isInternalWorkspace(db, args.accountId),
    ])
    if (internal || settings.feePct <= 0) return 'skipped'
    const rate = findRate(rates, args.recipient, category)
    if (!rate) {
      console.warn(`[template fee] no Meta rate for +${args.recipient.slice(0, 4)}… (${category}); fee skipped`)
      return 'skipped'
    }
    const units = feeUnits(rate.rate_inr, settings.feePct)
    if (units <= 0) return 'skipped'

    if (!settings.enforced) {
      const { data: wallet } = await db
        .from('wallets')
        .select('cycle_base')
        .eq('account_id', args.accountId)
        .eq('kind', 'message')
        .maybeSingle()
      if (!wallet || Number(wallet.cycle_base) <= 0) return 'skipped'
    }

    const { error } = await db.rpc('wallet_apply', {
      p_account_id: args.accountId,
      p_kind: 'message',
      p_entry: 'usage',
      p_amount: -units,
      p_ref: args.wamid,
      p_details: {
        category,
        country: rate.country,
        dial_prefix: rate.dial_prefix,
        meta_rate_inr: rate.rate_inr,
        fee_pct: settings.feePct,
      },
    })
    if (error) {
      if (error.code === '23505') return 'duplicate'
      console.error('[template fee] charge failed:', error)
      return 'error'
    }
    return 'charged'
  } catch (err) {
    console.error('[template fee] charge threw:', err)
    return 'error'
  }
}

export class MessageWalletEmptyError extends Error {
  readonly code = 'message_wallet_empty'
  constructor() {
    super(
      'Your message wallet is empty, so template messages are paused. Recharge in Settings > Wallets to send again.',
    )
    this.name = 'MessageWalletEmptyError'
  }
}

const sendCheckCache = new Map<string, { at: number; ok: boolean }>()

/**
 * May this workspace send a template now? Only says no when the
 * message-wallet switch is on, the workspace is not internal and its
 * message wallet is empty. A good answer is cached for 15 seconds so
 * a broadcast loop does not query the wallet for every recipient.
 */
export async function canSendTemplate(db: SupabaseClient, accountId: string): Promise<boolean> {
  const cached = sendCheckCache.get(accountId)
  if (cached && cached.ok && Date.now() - cached.at < 15_000) return true
  const settings = await loadBillingSettings(db)
  if (!settings.enforced) return true
  if (await isInternalWorkspace(db, accountId)) return true
  const { data } = await db
    .from('wallets')
    .select('balance')
    .eq('account_id', accountId)
    .eq('kind', 'message')
    .maybeSingle()
  const ok = Number(data?.balance ?? 0) > 0
  sendCheckCache.set(accountId, { at: Date.now(), ok })
  return ok
}

/** Is this WhatsApp Business account one of Metawox's own? */
export function isPlatformWaba(settings: BillingSettings, wabaId: string | null | undefined): boolean {
  return Boolean(wabaId) && settings.platformWabaIds.includes(String(wabaId))
}
