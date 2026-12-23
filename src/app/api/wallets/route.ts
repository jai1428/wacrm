import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiPlanCredits, loadWalletSettings, loadWallets } from '@/lib/wallets/server'
import { isInternalWorkspace, loadBillingSettings } from '@/lib/billing/template-fee'

/**
 * GET /api/wallets
 *
 * The workspace's two wallets, the wallet rules (tokens per credit,
 * minimum recharge) and, for admins, the latest ledger lines. Wallet
 * rows come through RLS (any member); the ledger is admin+ by RLS, so
 * agents get an empty list.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const admin = supabaseAdmin()
    const [wallets, settings, ledger, aiConfig, plan, billing, internal] = await Promise.all([
      loadWallets(supabase, accountId),
      loadWalletSettings(admin),
      supabase
        .from('wallet_ledger')
        .select('id, kind, entry, amount, charged, balance_after, paid_paise, details, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('ai_configs').select('provider').eq('account_id', accountId).maybeSingle(),
      loadAiPlanCredits(admin, accountId),
      loadBillingSettings(admin),
      isInternalWorkspace(admin, accountId),
    ])
    return NextResponse.json({
      wallets,
      settings: {
        tokensPerCredit: settings.tokensPerCredit,
        minTopupInr: settings.minTopupInr,
        messageFeePct: settings.messageFeePct,
        creditPriceInr:
          settings.creditPricePaise == null ? null : settings.creditPricePaise / 100,
      },
      usesMetawoxAi: aiConfig.data?.provider === 'metawox',
      plan,
      messageWalletEnforced: billing.enforced,
      internal,
      ledger: ledger.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
