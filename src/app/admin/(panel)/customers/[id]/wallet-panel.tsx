import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWalletSettings, loadWallets } from '@/lib/wallets/server'
import {
  formatCredits,
  formatMessageUnits,
  formatPaise,
  formatTokens,
  type WalletKind,
} from '@/lib/wallets/levels'
import { UsageBar } from '@/components/wallets/usage-bar'
import { ActionForm, SubmitButton } from '../../action-form'
import { setInternalWorkspace, walletTopup } from '../../actions'
import { loadAiPlanCredits } from '@/lib/wallets/server'
import { Panel, buttonClass, inputClass } from '../../ui'
import { formatDateTime } from '@/lib/admin/data'
import { BRAND } from '@/lib/brand'

interface LedgerRow {
  id: string
  kind: WalletKind
  entry: string
  charged: number
  balance_after: number
  paid_paise: number | null
  details: { mode?: string; input_tokens?: number; output_tokens?: number; note?: string | null }
  created_at: string
}

/** Both wallets of one workspace, with recharge for the billing team. */
export async function WalletPanel({ accountId, canRecharge }: { accountId: string; canRecharge: boolean }) {
  const db = supabaseAdmin()
  const [wallets, settings, ledger, aiCfg, plan, sub] = await Promise.all([
    loadWallets(db, accountId),
    loadWalletSettings(db),
    db
      .from('wallet_ledger')
      .select('id, kind, entry, charged, balance_after, paid_paise, details, created_at')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(12),
    db.from('ai_configs').select('provider').eq('account_id', accountId).maybeSingle(),
    loadAiPlanCredits(db, accountId),
    db.from('subscriptions').select('is_internal').eq('account_id', accountId).maybeSingle(),
  ])
  const internal = Boolean(sub.data?.is_internal)
  const per = settings.tokensPerCredit
  const rows = (ledger.data ?? []) as LedgerRow[]
  const aiMode = aiCfg.data?.provider === 'metawox' ? `${BRAND.name} AI` : aiCfg.data ? 'Own key' : 'Not set up'

  const show = (kind: WalletKind) => {
    const w = wallets[kind]
    const bal = Number(w.balance)
    return (
      <div key={kind} className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-medium">{kind === 'ai' ? 'AI wallet' : 'Message wallet'}</span>
          <span className="text-sm font-semibold tabular-nums">
            {kind === 'ai' ? `${formatCredits(bal, per)} credits` : formatMessageUnits(bal)}
          </span>
        </div>
        {w.cycle_base > 0 ? (
          <UsageBar balance={bal} base={Number(w.cycle_base)} />
        ) : (
          <p className="text-xs text-muted-foreground">Never recharged.</p>
        )}
        {kind === 'ai' && (
          <p className="text-xs text-muted-foreground">
            {formatTokens(bal)} tokens of top-up. Plan credits this month:{' '}
            {formatCredits(plan.planBalance, per)} of {formatCredits(plan.planAllowance, per)}. AI mode: {aiMode}.
          </p>
        )}
      </div>
    )
  }

  return (
    <Panel title="Wallets" aside={`1 credit = ${formatTokens(per)} tokens. Minimum recharge ₹${settings.minTopupInr}`}>
      <div className="space-y-5">
        {show('ai')}
        {show('message')}

        <ActionForm action={setInternalWorkspace} className="flex items-center justify-between gap-3 rounded-md border border-border p-3 text-[13px]">
          <input type="hidden" name="accountId" value={accountId} />
          <input type="hidden" name="internal" value={internal ? 'false' : 'true'} />
          <span>
            <span className="font-medium">{internal ? `${BRAND.name} team workspace` : 'Customer workspace'}</span>
            <span className="block text-xs text-muted-foreground">
              {internal
                ? `No template fees; may use ${BRAND.name} WhatsApp numbers.`
                : 'Pays template fees; must use its own WhatsApp Business account.'}
            </span>
          </span>
          {canRecharge && (
            <SubmitButton className={buttonClass}>{internal ? 'Make customer' : 'Make team workspace'}</SubmitButton>
          )}
        </ActionForm>

        {canRecharge && (
          <ActionForm action={walletTopup} className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
            <input type="hidden" name="accountId" value={accountId} />
            <label className="flex flex-col gap-1 text-[13px] font-medium">
              Wallet
              <select name="kind" className={`${inputClass} w-36`} defaultValue="ai">
                <option value="ai">AI (credits)</option>
                <option value="message">Message (₹)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-medium">
              Type
              <select name="entry" className={`${inputClass} w-36`} defaultValue="topup">
                <option value="topup">Recharge</option>
                <option value="adjustment">Adjustment</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-medium">
              Add
              <input name="amount" inputMode="decimal" placeholder="Credits or ₹" className={`${inputClass} w-28`} />
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-medium">
              Paid ₹
              <input name="paid" inputMode="decimal" placeholder={`${settings.minTopupInr}`} className={`${inputClass} w-24`} />
            </label>
            <label className="flex min-w-40 flex-1 flex-col gap-1 text-[13px] font-medium">
              Note
              <input name="note" placeholder="UPI ref or reason" className={inputClass} />
            </label>
            <SubmitButton className={buttonClass}>Apply</SubmitButton>
          </ActionForm>
        )}

        <div className="border-t border-border pt-3">
          <p className="mb-2 text-[13px] font-medium">Latest activity</p>
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">Nothing yet.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {rows.map((r) => (
                <li key={r.id} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {formatDateTime(r.created_at)} · {r.kind === 'ai' ? 'AI' : 'Message'} ·{' '}
                    {r.entry === 'usage'
                      ? `${r.details.mode ?? 'usage'}, ${formatTokens(r.details.input_tokens ?? 0)} in + ${formatTokens(r.details.output_tokens ?? 0)} out`
                      : `${r.entry}${r.paid_paise ? `, paid ${formatPaise(r.paid_paise)}` : ''}${r.details.note ? `, ${r.details.note}` : ''}`}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {r.kind === 'ai'
                      ? `${r.charged >= 0 ? '+' : '−'}${formatCredits(Math.abs(r.charged), per)} cr`
                      : `${r.charged >= 0 ? '+' : '−'}${formatMessageUnits(Math.abs(r.charged))}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  )
}
