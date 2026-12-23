// Shared, client-safe wallet helpers: units, usage levels and colours.

export type WalletKind = 'message' | 'ai'

/** Tokens in one AI credit. Mirrors platform_settings.ai_tokens_per_credit. */
export const DEFAULT_TOKENS_PER_CREDIT = 1000
/** Smallest recharge, in rupees. Mirrors platform_settings.wallet_min_topup_inr. */
export const DEFAULT_MIN_TOPUP_INR = 500

/**
 * The message wallet is kept in 1/100 paise so small fees (10% of
 * Rs 0.115 is Rs 0.0115) are charged exactly: Rs 1 = 10,000 units.
 */
export const MESSAGE_UNITS_PER_RUPEE = 10000

/** Rs amount of message-wallet units, e.g. "₹12.50" or "₹0.0863". */
export function formatMessageUnits(units: number): string {
  const rupees = units / MESSAGE_UNITS_PER_RUPEE
  const digits = Math.abs(rupees) > 0 && Math.abs(rupees) < 1 ? 4 : 2
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: digits,
  })}`
}

/** 0 = fine, then 70 / 80 / 90 / 100 (stopped). */
export type WalletLevel = 0 | 70 | 80 | 90 | 100

export interface WalletRow {
  kind: WalletKind
  /** message: 1/100 paise (see MESSAGE_UNITS_PER_RUPEE). ai: tokens. */
  balance: number
  /** Balance right after the last recharge. */
  cycle_base: number
  alert_level: number
  last_topup_at: string | null
  /** AI wallet only: this month's plan credits, in tokens. */
  plan_balance?: number
  plan_allowance?: number
  plan_period_start?: string | null
}

/** Share of the last recharge already used, 0–100. */
export function usedPercent(balance: number, base: number): number {
  if (balance <= 0) return 100
  if (base <= 0) return 0
  return Math.min(100, Math.max(0, ((base - balance) / base) * 100))
}

/** Same rule as the SQL wallet_level() function. */
export function walletLevel(balance: number, base: number): WalletLevel {
  if (balance <= 0) return 100
  const used = usedPercent(balance, base)
  if (used >= 90) return 90
  if (used >= 80) return 80
  if (used >= 70) return 70
  return 0
}

/**
 * Colour steps for the usage bar: yellow at 70% used, orange at 80%,
 * amber at 90%, red at 100% (stopped). The amber is a deep, dark shade
 * so 90% reads as more urgent than 80% orange.
 */
export const LEVEL_STYLE: Record<
  WalletLevel,
  { bar: string; text: string; label: string }
> = {
  0: { bar: 'bg-brand-green', text: 'text-status-good', label: 'Healthy' },
  70: { bar: 'bg-[#EAB308]', text: 'text-[#A16207]', label: '70% used' },
  80: { bar: 'bg-[#F97316]', text: 'text-[#C2410C]', label: '80% used' },
  90: { bar: 'bg-[#B45309]', text: 'text-[#92400E]', label: '90% used, recharge now' },
  100: { bar: 'bg-[#DC2626]', text: 'text-[#B91C1C]', label: 'Empty, stopped' },
}

export function tokensToCredits(tokens: number, perCredit = DEFAULT_TOKENS_PER_CREDIT): number {
  return tokens / perCredit
}

/** "12.4" style credits, one decimal, no trailing ".0". */
export function formatCredits(tokens: number, perCredit = DEFAULT_TOKENS_PER_CREDIT): string {
  const c = Math.floor((tokens / perCredit) * 10) / 10
  return c.toLocaleString('en-IN', { maximumFractionDigits: 1 })
}

export function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatTokens(tokens: number): string {
  return tokens.toLocaleString('en-IN')
}

/** Display text for a wallet balance. */
export function formatBalance(kind: WalletKind, amount: number, perCredit?: number): string {
  return kind === 'ai' ? `${formatCredits(amount, perCredit)} credits` : formatMessageUnits(amount)
}
