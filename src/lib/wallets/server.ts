import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiUsage } from '@/lib/ai/types'
import {
  DEFAULT_MIN_TOPUP_INR,
  DEFAULT_TOKENS_PER_CREDIT,
  type WalletKind,
  type WalletRow,
} from './levels'

export interface WalletSettings {
  tokensPerCredit: number
  /** Paise per AI credit, or null while the price is not decided. */
  creditPricePaise: number | null
  minTopupInr: number
  messageFeePct: number
}

/** Platform wallet settings. Needs the service-role client. */
export async function loadWalletSettings(db: SupabaseClient): Promise<WalletSettings> {
  const { data } = await db
    .from('platform_settings')
    .select('ai_tokens_per_credit, ai_credit_price_paise, wallet_min_topup_inr, message_fee_pct')
    .eq('id', 1)
    .maybeSingle()
  return {
    tokensPerCredit: data?.ai_tokens_per_credit ?? DEFAULT_TOKENS_PER_CREDIT,
    creditPricePaise: data?.ai_credit_price_paise ?? null,
    minTopupInr: data?.wallet_min_topup_inr ?? DEFAULT_MIN_TOPUP_INR,
    messageFeePct: Number(data?.message_fee_pct ?? 10),
  }
}

export async function loadWallets(
  db: SupabaseClient,
  accountId: string,
): Promise<Record<WalletKind, WalletRow>> {
  const { data } = await db
    .from('wallets')
    .select('kind, balance, cycle_base, alert_level, last_topup_at')
    .eq('account_id', accountId)
  const empty = (kind: WalletKind): WalletRow => ({
    kind,
    balance: 0,
    cycle_base: 0,
    alert_level: 100,
    last_topup_at: null,
  })
  const out: Record<WalletKind, WalletRow> = { message: empty('message'), ai: empty('ai') }
  for (const row of (data ?? []) as WalletRow[]) {
    out[row.kind] = { ...row, balance: Number(row.balance), cycle_base: Number(row.cycle_base) }
  }
  return out
}

/**
 * True when the AI wallet has tokens left: this month's plan credits
 * or top-up credits. Starts a new month of plan credits when due.
 * Needs the service-role client.
 */
export async function hasAiBalance(db: SupabaseClient, accountId: string): Promise<boolean> {
  const { data, error } = await db.rpc('ai_wallet_available', { p_account_id: accountId })
  if (error) {
    console.error('[wallets] balance check failed:', error)
    return false
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { balance: number; plan_balance: number }
    | undefined
  return Number(row?.balance ?? 0) + Number(row?.plan_balance ?? 0) > 0
}

export interface AiPlanCredits {
  planBalance: number
  planAllowance: number
  periodStart: string | null
}

/** This month's plan credits for the AI wallet (refreshed when due). */
export async function loadAiPlanCredits(
  db: SupabaseClient,
  accountId: string,
): Promise<AiPlanCredits> {
  const { data } = await db.rpc('ai_wallet_available', { p_account_id: accountId })
  const row = (Array.isArray(data) ? data[0] : data) as
    | { plan_balance: number; plan_allowance: number; plan_period_start: string | null }
    | undefined
  return {
    planBalance: Number(row?.plan_balance ?? 0),
    planAllowance: Number(row?.plan_allowance ?? 0),
    periodStart: row?.plan_period_start ?? null,
  }
}

/** Rough token count when a provider does not report usage (~4 characters per token). */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

export interface ChargeAiArgs {
  accountId: string
  usage: AiUsage | null
  /** Used when the provider returned no usage. */
  fallbackText: string
  mode: 'auto_reply' | 'draft' | 'playground' | 'insight' | 'follow_up' | 'help' | 'web_chat' | 'translate' | 'intent'
  model: string
  conversationId?: string | null
  actorUserId?: string | null
}

/**
 * Take the tokens of one Metawox AI call from the AI wallet: input
 * tokens + output tokens, exactly as the provider reported them. Never
 * throws; a failed charge is logged.
 */
export async function chargeAiTokens(db: SupabaseClient, args: ChargeAiArgs): Promise<void> {
  const input = args.usage?.promptTokens ?? 0
  const output = args.usage?.completionTokens ?? 0
  const total = args.usage?.totalTokens || input + output || estimateTokens(args.fallbackText)
  try {
    const { error } = await db.rpc('wallet_apply', {
      p_account_id: args.accountId,
      p_kind: 'ai',
      p_entry: 'usage',
      p_amount: -total,
      p_ref: args.conversationId ?? null,
      p_details: {
        mode: args.mode,
        model: args.model,
        input_tokens: input,
        output_tokens: output,
        estimated: !args.usage,
      },
      p_actor: args.actorUserId ?? null,
    })
    if (error) console.error('[wallets] AI charge failed:', error)
  } catch (err) {
    console.error('[wallets] AI charge threw:', err)
  }
}
