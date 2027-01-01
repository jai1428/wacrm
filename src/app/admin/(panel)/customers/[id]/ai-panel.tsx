import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWalletSettings } from '@/lib/wallets/server'
import { parseControls } from '@/lib/ai/controls'
import { estimateCostUsd } from '@/lib/ai/model-prices'
import { buildUsageReport, type SummaryRow } from '@/lib/ai/usage-report'
import { formatCredits, formatPaise } from '@/lib/wallets/levels'
import { formatDateTime, requestTime } from '@/lib/admin/data'
import { BRAND } from '@/lib/brand'
import { ActionForm, SubmitButton } from '../../action-form'
import { saveAiPlatformControls } from '../../actions'
import { Panel, buttonClass, inputClass } from '../../ui'

interface LogRow {
  id: string
  created_at: string
  mode: string
  status: string
  error: string | null
  user_id: string | null
  model: string | null
  total_tokens: number
  wallet_tokens: number
}

function monthStart(now: number): Date {
  // Calendar month in India (the default time zone for AI limits).
  const ist = new Date(now + 330 * 60_000)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60_000)
}

/**
 * One workspace's AI use for the platform admin (roadmap #80): this month
 * by AI tool, what was taken from the AI wallet and what it earned, an
 * estimate of the provider cost, the latest log lines, and platform limits.
 */
export async function AiPanel({ accountId, canManage }: { accountId: string; canManage: boolean }) {
  const db = supabaseAdmin()
  const since = monthStart(requestTime())
  const [{ data: summary }, { data: controlsRow }, settings, { data: log }, { data: costRows }] = await Promise.all([
    db.rpc('ai_usage_summary', {
      p_account_id: accountId,
      p_since: since.toISOString(),
      p_until: new Date(requestTime() + 60_000).toISOString(),
      p_time_zone: 'Asia/Kolkata',
    }),
    db.from('ai_controls').select('*').eq('account_id', accountId).maybeSingle(),
    loadWalletSettings(db),
    db
      .from('ai_usage_log')
      .select('id, created_at, mode, status, error, user_id, model, total_tokens, wallet_tokens')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(15),
    // Metawox AI use this month, for the provider cost estimate.
    db
      .from('ai_usage_log')
      .select('model, prompt_tokens, completion_tokens')
      .eq('account_id', accountId)
      .eq('billed_to_wallet', true)
      .gte('created_at', since.toISOString())
      .limit(20_000),
  ])
  const report = buildUsageReport((summary ?? []) as SummaryRow[], [])
  const controls = parseControls(controlsRow as Record<string, unknown> | null)
  const per = settings.tokensPerCredit
  const walletCredits = report.totals.walletTokens / per
  const revenuePaise = settings.creditPricePaise ? Math.round(walletCredits * settings.creditPricePaise) : null
  let costUsd = 0
  let costKnown = true
  for (const r of (costRows ?? []) as { model: string | null; prompt_tokens: number; completion_tokens: number }[]) {
    const c = estimateCostUsd(r.model, r.prompt_tokens, r.completion_tokens)
    if (c === null) costKnown = false
    else costUsd += c
  }
  const rows = (log ?? []) as LogRow[]

  return (
    <Panel title="AI usage" aside="This month (India time), every AI use">
      <div className="space-y-4">
        {(controls.platformBlocked || controls.platformCapCredits) && (
          <p className="rounded-md border border-status-warning/30 bg-status-warning/10 p-2 text-[13px]">
            {controls.platformBlocked ? 'AI is turned off for this workspace by the platform.' : ''}
            {controls.platformCapCredits ? ` Platform limit: ${controls.platformCapCredits.toLocaleString('en-IN')} credits a month.` : ''}
          </p>
        )}

        <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">AI uses</dt>
            <dd className="font-semibold tabular-nums">{report.totals.calls.toLocaleString('en-IN')}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Credits used (all AI)</dt>
            <dd className="font-semibold tabular-nums">{formatCredits(report.totals.tokens, per)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Taken from AI wallet</dt>
            <dd className="font-semibold tabular-nums">
              {formatCredits(report.totals.walletTokens, per)}
              {revenuePaise !== null && <span className="block text-xs font-normal text-muted-foreground">{formatPaise(revenuePaise)} at the credit price</span>}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Provider cost ({BRAND.name} AI)</dt>
            <dd className="font-semibold tabular-nums">
              {costUsd > 0 || costKnown ? `US$ ${costUsd.toFixed(2)}` : '—'}
              <span className="block text-xs font-normal text-muted-foreground">
                {costKnown ? 'Estimate from list prices' : 'Partial: some models have no price set'}
              </span>
            </dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          Own AI keys: {controls.ownKeysAllowed ? 'allowed' : 'not allowed'}. Failed: {report.totals.failed} · Blocked by limits: {report.totals.blocked}. Own-key use is counted in credits but costs {BRAND.name} nothing.
        </p>

        {report.byFeature.length > 0 && (
          <table className="w-full text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">AI tool</th>
                <th className="py-1 text-right font-medium">Uses</th>
                <th className="py-1 text-right font-medium">Credits</th>
                <th className="py-1 text-right font-medium">From wallet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.byFeature.map((f) => (
                <tr key={f.feature}>
                  <td className="py-1">{f.feature}</td>
                  <td className="py-1 text-right tabular-nums">{f.calls}</td>
                  <td className="py-1 text-right tabular-nums">{formatCredits(f.tokens, per)}</td>
                  <td className="py-1 text-right tabular-nums">{formatCredits(f.walletTokens, per)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="border-t border-border pt-3">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-[13px] font-medium">Latest AI log</p>
            <a href={`/admin/customers/${accountId}/ai-log`} className="text-[13px] font-medium text-primary hover:underline">
              Download full log (CSV)
            </a>
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">No AI use yet.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {rows.map((r) => (
                <li key={r.id} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {formatDateTime(r.created_at)} · {r.mode} · {r.user_id ? 'person' : 'automatic'}
                    {r.status !== 'ok' ? ` · ${r.status}${r.error ? ` (${r.error.slice(0, 60)})` : ''}` : ''}
                    {r.model ? ` · ${r.model}` : ''}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatCredits(r.total_tokens, per)} cr{r.wallet_tokens ? ' (wallet)' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {canManage && (
          <ActionForm action={saveAiPlatformControls} className="space-y-3 border-t border-border pt-4">
            <input type="hidden" name="accountId" value={accountId} />
            <p className="text-[13px] font-medium">Platform AI limits</p>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="blocked" defaultChecked={controls.platformBlocked} />
              Turn off all AI for this workspace
            </label>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" name="ownKeys" defaultChecked={controls.ownKeysAllowed} className="mt-0.5" />
              <span>
                Allow own AI keys
                <span className="block text-xs text-muted-foreground">
                  Off by default, so AI runs on {BRAND.name} AI and is paid from the AI wallet. Turn on only when the customer asks to use their
                  own OpenAI or Anthropic key (also needed for knowledge-base semantic search and the voice agent). Own-key use earns no AI margin.
                </span>
              </span>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[13px] font-medium">
                Monthly limit (credits)
                <input
                  name="cap"
                  inputMode="numeric"
                  placeholder="No limit"
                  defaultValue={controls.platformCapCredits ?? ''}
                  className={`${inputClass} w-40`}
                />
              </label>
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-[13px] font-medium">
                Note the workspace sees
                <input name="note" defaultValue={controls.platformNote ?? ''} placeholder="Why, and who to contact" className={inputClass} />
              </label>
              <SubmitButton className={buttonClass}>Save</SubmitButton>
            </div>
            <p className="text-xs text-muted-foreground">
              Applies to every AI use, on {BRAND.name} AI and on the workspace&apos;s own key. The workspace sees these limits but can&apos;t change them.
            </p>
          </ActionForm>
        )}
      </div>
    </Panel>
  )
}
