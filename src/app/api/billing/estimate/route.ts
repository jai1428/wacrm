import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import {
  feeUnits,
  findRate,
  isInternalWorkspace,
  loadBillingSettings,
  loadRates,
  toBillableCategory,
} from '@/lib/billing/template-fee'

/**
 * GET /api/billing/estimate?category=MARKETING&dial=91
 *
 * What one template message is likely to cost, for the cost estimate
 * before a broadcast: Meta's rate (billed by Meta to the customer's
 * own WhatsApp Business account) and the Metawox fee (from the
 * message wallet). `dial` is the audience's dialling code; it defaults
 * to India. Also returns the message wallet balance.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const url = new URL(request.url)
    const category = toBillableCategory(url.searchParams.get('category'))
    const dial = (url.searchParams.get('dial') || '91').replace(/\D/g, '') || '91'
    const admin = supabaseAdmin()
    const [settings, rates, internal, wallet] = await Promise.all([
      loadBillingSettings(admin),
      loadRates(admin),
      isInternalWorkspace(admin, accountId),
      supabase
        .from('wallets')
        .select('balance')
        .eq('account_id', accountId)
        .eq('kind', 'message')
        .maybeSingle(),
    ])
    const rate = category ? findRate(rates, dial, category) : null
    return NextResponse.json({
      category,
      country: rate?.country ?? null,
      metaRateInr: rate?.rate_inr ?? null,
      feeUnitsPerMessage: rate && !internal ? feeUnits(rate.rate_inr, settings.feePct) : 0,
      feePct: settings.feePct,
      internal,
      enforced: settings.enforced,
      messageBalanceUnits: Number(wallet.data?.balance ?? 0),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
