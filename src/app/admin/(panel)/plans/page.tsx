import { can, requireAdmin } from '@/lib/admin/auth'
import { FEATURE_KEYS, LIMIT_KEYS, loadPlans, loadSettings, loadWorkspaces } from '@/lib/admin/data'
import { ActionForm, SubmitButton } from '../action-form'
import { savePlans, saveWalletSettings } from '../actions'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWalletSettings } from '@/lib/wallets/server'
import { PageHeader, Panel, inputClass, primaryButtonClass } from '../ui'

export const metadata = { title: 'Plans and limits' }

export default async function PlansPage() {
  const session = await requireAdmin('view')
  const [plans, settings, workspaces, wallet] = await Promise.all([
    loadPlans(),
    loadSettings(),
    loadWorkspaces(),
    loadWalletSettings(supabaseAdmin()),
  ])
  const editable = can(session.role, 'manage_plans')
  const subsByPlan = (id: string) =>
    workspaces.filter((w) => w.sub?.planId === id && (w.sub.status === 'active' || w.sub.status === 'past_due')).length

  return (
    <>
    <ActionForm action={savePlans} className="flex flex-col gap-6">
      <PageHeader
        title="Plans and limits"
        lead="Set prices and what each plan includes. Leave a limit empty for unlimited."
        actions={editable ? <SubmitButton className={primaryButtonClass}>Save changes</SubmitButton> : undefined}
      />

      <fieldset disabled={!editable} className="contents">
        <Panel>
          <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="block text-sm font-semibold">Show prices on metawox.com</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Off: the website says &quot;Price at launch&quot;.</span>
              </span>
              <input type="checkbox" name="showPrices" defaultChecked={settings.showPrices} className="mt-1 h-5 w-5 accent-[var(--color-primary)]" />
            </label>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="trialDays" className="text-sm font-semibold">
                Free trial length
              </label>
              <div className="flex items-center gap-2">
                <input id="trialDays" name="trialDays" type="number" min={0} max={90} defaultValue={settings.trialDays} className={`${inputClass} w-20`} />
                <span className="text-[13px] text-muted-foreground">days, for new workspaces</span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="yearlyMonthsFree" className="text-sm font-semibold">
                Yearly discount
              </label>
              <div className="flex items-center gap-2">
                <input id="yearlyMonthsFree" name="yearlyMonthsFree" type="number" min={0} max={6} defaultValue={settings.yearlyMonthsFree} className={`${inputClass} w-20`} />
                <span className="text-[13px] text-muted-foreground">months free when paid yearly</span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">GST</span>
              <span className="text-[13px] text-muted-foreground">18% is added at checkout. Prices below are before GST.</span>
            </div>
          </div>
        </Panel>

        <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
          <table className="w-full min-w-[880px] border-collapse text-sm">
            <caption className="sr-only">Plan prices and limits</caption>
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="w-[30%] px-5 py-4 text-left text-[13px] font-medium text-muted-foreground">
                  What the plan includes
                </th>
                {plans.map((p) => (
                  <th key={p.id} scope="col" className="px-5 py-4 text-left">
                    <span className="flex items-center gap-2 text-base font-bold">
                      {p.name}
                      {p.isRecommended && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Recommended</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-muted-foreground">{subsByPlan(p.id)} paying workspaces</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border">
                <th scope="row" className="px-5 py-3.5 text-left font-semibold">
                  Monthly price, ₹
                </th>
                {plans.map((p) => (
                  <td key={p.id} className="px-5 py-2.5">
                    <input
                      name={`${p.id}.price`}
                      aria-label={`${p.name} monthly price in rupees`}
                      inputMode="numeric"
                      placeholder="Not set"
                      defaultValue={p.monthlyPriceInr ?? ''}
                      className={`${inputClass} w-36`}
                    />
                  </td>
                ))}
              </tr>
              {LIMIT_KEYS.map((k) => (
                <tr key={k.key} className="border-t border-border">
                  <th scope="row" className="px-5 py-3.5 text-left font-medium">
                    {k.label}
                    <span className="block text-xs font-normal text-muted-foreground">{k.help}</span>
                  </th>
                  {plans.map((p) => {
                    const v = p.limits[k.key]
                    return (
                      <td key={p.id} className="px-5 py-2.5">
                        <input
                          name={`${p.id}.limit.${k.key}`}
                          aria-label={`${p.name}: ${k.label}`}
                          inputMode="numeric"
                          placeholder="Unlimited"
                          defaultValue={v == null ? '' : v}
                          className={`${inputClass} w-36`}
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
              {FEATURE_KEYS.map((f) => (
                <tr key={f.key} className="border-t border-border">
                  <th scope="row" className="px-5 py-3.5 text-left font-medium">
                    {f.label}
                  </th>
                  {plans.map((p) => (
                    <td key={p.id} className="px-5 py-2.5">
                      <label className="flex items-center gap-2 text-[13px]">
                        <input type="checkbox" name={`${p.id}.feature.${f.key}`} defaultChecked={!!p.features[f.key]} className="h-4 w-4 accent-[var(--color-primary)]" />
                        Included<span className="sr-only"> in {p.name}</span>
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      <p className="text-[13px] text-muted-foreground">
        {editable
          ? 'Limits are saved here now. Enforcing them inside customer workspaces, and creating the matching Razorpay plans, comes with the billing step.'
          : 'Only a super admin can change plans.'}
      </p>
    </ActionForm>

    <ActionForm action={saveWalletSettings} className="flex flex-col gap-4">
      <Panel title="Wallets" aside="Message wallet and AI wallet, for every workspace">
        <fieldset disabled={!editable} className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Tokens in 1 AI credit
            <input name="tokensPerCredit" inputMode="numeric" defaultValue={wallet.tokensPerCredit} className={`${inputClass} w-32`} />
            <span className="text-xs font-normal text-muted-foreground">Input + output tokens, as the AI provider counts them.</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Price of 1 AI credit (₹)
            <input
              name="creditPriceInr"
              inputMode="decimal"
              defaultValue={wallet.creditPricePaise == null ? '' : wallet.creditPricePaise / 100}
              placeholder="Not set"
              className={`${inputClass} w-32`}
            />
            <span className="text-xs font-normal text-muted-foreground">Decide in the P&amp;L. Leave empty until then.</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Minimum recharge (₹)
            <input name="minTopupInr" inputMode="numeric" defaultValue={wallet.minTopupInr} className={`${inputClass} w-32`} />
            <span className="text-xs font-normal text-muted-foreground">Applies to both wallets.</span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Metawox fee on template messages (%)
            <input name="messageFeePct" inputMode="decimal" defaultValue={wallet.messageFeePct} className={`${inputClass} w-32`} />
            <span className="text-xs font-normal text-muted-foreground">Of Meta&apos;s rate, taken from the message wallet.</span>
          </label>
        </fieldset>
        {editable && (
          <div>
            <SubmitButton className={primaryButtonClass}>Save wallet settings</SubmitButton>
          </div>
        )}
      </Panel>
    </ActionForm>
    </>
  )
}
