import { CURRENCIES } from '@/lib/currency'

/**
 * Calling code → the currency customers there usually expect. Longest
 * code wins (971 before 9…). Only currencies offered in pickers.
 */
const BY_CALLING_CODE: [string, string][] = [
  ['971', 'AED'],
  ['234', 'NGN'],
  ['91', 'INR'],
  ['44', 'GBP'],
  ['65', 'SGD'],
  ['61', 'AUD'],
  ['27', 'ZAR'],
  ['55', 'BRL'],
  ['52', 'MXN'],
  ['57', 'COP'],
  ['81', 'JPY'],
  ['86', 'CNY'],
  ['1', 'USD'],
]

/**
 * The currency a new quotation starts in: from the customer's phone
 * number (+91 → INR, +971 → AED…), else the workspace's currency.
 * The teammate can always pick another.
 */
export function suggestQuoteCurrency(phone: string | null | undefined, workspaceCurrency: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length >= 8) {
    const hit = BY_CALLING_CODE.find(([code]) => digits.startsWith(code))
    if (hit && CURRENCIES.some((c) => c.code === hit[1])) return hit[1]
  }
  return workspaceCurrency && /^[A-Z]{3}$/.test(workspaceCurrency) ? workspaceCurrency : 'INR'
}

/** The picker's choices, keeping a quotation's own currency even if it isn't in the usual list. */
export function quoteCurrencyOptions(current: string): { code: string; symbol: string }[] {
  const list = CURRENCIES.map((c) => ({ code: c.code, symbol: c.symbol }))
  if (current && !list.some((c) => c.code === current)) list.unshift({ code: current, symbol: current })
  return list
}
