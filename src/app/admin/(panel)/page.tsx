import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import {
  daysUntil,
  formatInr,
  formatNumber,
  loadPlans,
  loadWorkspaces,
  timeAgo,
  formatDate,
  requestTime,
} from '@/lib/admin/data'
import { Kpi, PageHeader, Panel, Pill, StatusPill, Th, Td, Empty, type Tone } from './ui'
import { BRAND } from '@/lib/brand'
import { loadWalletSettings } from '@/lib/wallets/server'
import { formatCredits } from '@/lib/wallets/levels'

export const metadata = { title: 'Overview' }

const WEEKS = 12

export default async function AdminOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  await requireAdmin('view')
  const { error } = await searchParams
  // AI use this month (India time) across workspaces, roadmap #80.
  const istNow = new Date(requestTime() + 330 * 60_000)
  const aiSince = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1) - 330 * 60_000)
  const [workspaces, plans, lowWallets, aiUse, walletSettings] = await Promise.all([
    loadWorkspaces(),
    loadPlans(),
    supabaseAdmin()
      .from('wallets')
      .select('account_id, kind, balance, alert_level')
      .gte('alert_level', 90)
      .gt('cycle_base', 0)
      .order('alert_level', { ascending: false })
      .limit(20),
    supabaseAdmin().rpc('ai_usage_by_account', { p_since: aiSince.toISOString() }),
    loadWalletSettings(supabaseAdmin()),
  ])
  type AiUseRow = { account_id: string; calls: number; total_tokens: number; wallet_tokens: number; failed: number; blocked: number }
  const aiRows = ((aiUse.data ?? []) as AiUseRow[])
    .map((r) => ({ ...r, calls: Number(r.calls), total_tokens: Number(r.total_tokens), wallet_tokens: Number(r.wallet_tokens) }))
    .sort((a, b) => b.total_tokens - a.total_tokens)
  const aiPer = walletSettings.tokensPerCredit
  const aiTotalWallet = aiRows.reduce((n, r) => n + r.wallet_tokens, 0)
  const now = requestTime()
  const planById = new Map(plans.map((p) => [p.id, p]))

  const paying = workspaces.filter((w) => w.sub?.status === 'active' || w.sub?.status === 'past_due')
  const trials = workspaces.filter((w) => w.sub?.status === 'trialing')
  const trialsEndingSoon = trials.filter((w) => {
    const d = daysUntil(w.sub?.trialEndsAt, now)
    return d !== null && d >= 0 && d <= 7
  })
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const cancelledThisMonth = workspaces.filter(
    (w) => w.sub?.status === 'cancelled' && new Date(w.sub.statusChangedAt) >= monthStart,
  )
  const messages30d = workspaces.reduce((n, w) => n + w.messagesSent30d, 0)

  const active = workspaces.filter((w) => w.sub?.status === 'active')
  const pricesMissing = active.some((w) => planById.get(w.sub!.planId)?.monthlyPriceInr == null)
  const mrr = active.reduce((sum, w) => {
    const price = planById.get(w.sub!.planId)?.monthlyPriceInr ?? 0
    return sum + Math.round(price * (1 - (w.sub!.discountPct ?? 0) / 100))
  }, 0)

  // Signups per week for the last 12 weeks.
  const weekMs = 7 * 86400000
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const end = now - (WEEKS - 1 - i) * weekMs
    const start = end - weekMs
    const count = workspaces.filter((w) => {
      const t = new Date(w.createdAt).getTime()
      return t > start && t <= end
    }).length
    return { end, count }
  })
  const maxWeek = Math.max(1, ...weeks.map((w) => w.count))

  type Alert = { tag: string; tone: Tone; title: string; detail: string; href: string; cta: string }
  const alerts: Alert[] = []
  const pastDue = workspaces.filter((w) => w.sub?.status === 'past_due')
  if (pastDue.length)
    alerts.push({
      tag: 'Payment failed',
      tone: 'critical',
      title: `${pastDue.length} workspace${pastDue.length === 1 ? '' : 's'} past due`,
      detail: pastDue.slice(0, 3).map((w) => w.name).join(', '),
      href: '/admin/billing',
      cta: 'Review',
    })
  if (trialsEndingSoon.length)
    alerts.push({
      tag: 'Trial ending',
      tone: 'warning',
      title: `${trialsEndingSoon.length} trial${trialsEndingSoon.length === 1 ? '' : 's'} end in the next 7 days`,
      detail: `${trialsEndingSoon.filter((w) => w.messagesSent30d > 0).length} of them have sent messages.`,
      href: '/admin/customers?status=trialing',
      cta: 'See list',
    })
  const notConnected = workspaces.filter(
    (w) => w.waStatus !== 'connected' && now - new Date(w.createdAt).getTime() > 2 * 86400000 && w.sub?.status !== 'cancelled',
  )
  if (notConnected.length)
    alerts.push({
      tag: 'Not connected',
      tone: 'warning',
      title: `${notConnected.length} workspace${notConnected.length === 1 ? ' has' : 's have'} not connected WhatsApp`,
      detail: 'Signed up more than 2 days ago. A setup call could help.',
      href: '/admin/whatsapp',
      cta: 'Open',
    })
  const notRegistered = workspaces.filter((w) => w.waStatus === 'connected' && !w.waRegisteredAt)
  if (notRegistered.length)
    alerts.push({
      tag: 'Inbound off',
      tone: 'critical',
      title: `${notRegistered.length} number${notRegistered.length === 1 ? ' is' : 's are'} not registered for incoming messages`,
      detail: notRegistered.slice(0, 3).map((w) => w.name).join(', '),
      href: '/admin/whatsapp',
      cta: 'Open',
    })

  // Wallets at 90% used or empty, since their last recharge.
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]))
  for (const w of lowWallets.data ?? []) {
    const label = w.kind === 'ai' ? 'AI wallet' : 'Message wallet'
    const empty = w.alert_level >= 100
    alerts.push({
      tag: empty ? `${label} empty` : `${label} 90%`,
      tone: empty ? 'critical' : 'warning',
      title: `${nameById.get(w.account_id) ?? 'A workspace'}: ${label.toLowerCase()} ${empty ? 'is empty' : 'is 90% used'}`,
      detail: empty
        ? w.kind === 'ai'
          ? `${BRAND.name} AI has stopped for this workspace.`
          : 'Template messages have stopped for this workspace.'
        : 'The customer has been alerted. A reminder call could help.',
      href: `/admin/customers/${w.account_id}`,
      cta: 'Open',
    })
  }

  const planMix = plans.map((p) => ({ plan: p, count: paying.filter((w) => w.sub!.planId === p.id).length }))
  const payingTotal = paying.length

  return (
    <>
      {error === 'forbidden' && (
        <p role="alert" className="rounded-[10px] border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Your role cannot open that page. Ask a super admin if you need access.
        </p>
      )}
      <PageHeader
        title="Overview"
        lead={`How ${BRAND.name} is doing across every workspace. ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}.`}
      />

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(190px,1fr))]">
        <Kpi
          label="Monthly recurring revenue"
          value={pricesMissing && active.length ? 'Set prices' : formatInr(mrr)}
          note={pricesMissing && active.length ? 'Some plans have no price yet' : 'Before GST, after discounts'}
          tone={pricesMissing && active.length ? 'warning' : 'muted'}
        />
        <Kpi label="Paying workspaces" value={formatNumber(paying.length)} note={`${active.length} up to date`} tone="good" />
        <Kpi
          label="In free trial"
          value={formatNumber(trials.length)}
          note={`${trialsEndingSoon.length} end this week`}
          tone={trialsEndingSoon.length ? 'warning' : 'muted'}
        />
        <Kpi label="Cancelled this month" value={formatNumber(cancelledThisMonth.length)} />
        <Kpi label="WhatsApp messages sent" value={formatNumber(messages30d)} note="All workspaces, last 30 days" />
      </div>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        <Panel title="New workspaces each week" aside="Last 12 weeks">
          <div
            role="img"
            aria-label={`New workspaces per week: ${weeks.map((w) => w.count).join(', ')}`}
            className="flex h-48 items-end gap-2 border-b border-border pb-1"
          >
            {weeks.map((w) => (
              <div key={w.end} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[11px] text-muted-foreground">{w.count || ''}</span>
                <div className="w-full rounded-t bg-primary" style={{ height: `${(w.count / maxWeek) * 85}%`, minHeight: w.count ? 4 : 0 }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{formatDate(new Date(weeks[0].end - weekMs).toISOString())}</span>
            <span>Today</span>
          </div>
        </Panel>

        <Panel title="Needs your attention" aside={`${alerts.length} item${alerts.length === 1 ? '' : 's'}`}>
          {alerts.length === 0 ? (
            <Empty>Nothing needs you right now.</Empty>
          ) : (
            <ul className="flex flex-col">
              {alerts.map((a) => (
                <li key={a.title} className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
                  <Pill tone={a.tone}>{a.tag}</Pill>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{a.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.detail}</p>
                  </div>
                  <Link href={a.href} className="whitespace-nowrap text-[13px] font-semibold text-primary hover:underline">
                    {a.cta}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        <Panel
          title="Newest workspaces"
          aside={
            <Link href="/admin/customers" className="text-[13px] font-semibold text-primary hover:underline">
              See all customers
            </Link>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th className="pl-0">Workspace</Th>
                  <Th>Status</Th>
                  <Th>WhatsApp</Th>
                  <Th className="pr-0">Signed up</Th>
                </tr>
              </thead>
              <tbody>
                {workspaces.slice(0, 6).map((w) => (
                  <tr key={w.id} className="border-t border-border">
                    <Td className="pl-0">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold hover:text-primary">
                        {w.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">{w.ownerName || w.ownerEmail}</div>
                    </Td>
                    <Td>
                      <StatusPill status={w.sub?.status} />
                    </Td>
                    <Td className={w.waStatus === 'connected' ? 'text-status-good' : 'text-status-warning'}>
                      {w.waStatus === 'connected' ? 'Connected' : 'Not connected'}
                    </Td>
                    <Td className="pr-0 text-muted-foreground">{timeAgo(w.createdAt, now)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="AI use this month" aside={`${formatCredits(aiTotalWallet, aiPer)} credits from AI wallets`}>
          {aiRows.length === 0 ? (
            <Empty>No AI use this month yet.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <Th>Workspace</Th>
                  <Th>Uses</Th>
                  <Th>Credits</Th>
                  <Th>From wallet</Th>
                </tr>
              </thead>
              <tbody>
                {aiRows.slice(0, 10).map((r) => (
                  <tr key={r.account_id}>
                    <Td>
                      <Link href={`/admin/customers/${r.account_id}`} className="font-medium hover:underline">
                        {nameById.get(r.account_id) ?? 'Workspace'}
                      </Link>
                    </Td>
                    <Td>{formatNumber(r.calls)}</Td>
                    <Td>{formatCredits(r.total_tokens, aiPer)}</Td>
                    <Td>{formatCredits(r.wallet_tokens, aiPer)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Plan mix" aside={`${payingTotal} paying`}>
          {payingTotal === 0 ? (
            <Empty>No paying workspaces yet. They appear here once customers subscribe.</Empty>
          ) : (
            <div
              role="img"
              aria-label={planMix.map((m) => `${m.count} ${m.plan.name}`).join(', ')}
              className="flex h-3.5 overflow-hidden rounded-full bg-muted"
            >
              {planMix.map((m, i) => (
                <span
                  key={m.plan.id}
                  style={{ width: `${(m.count / payingTotal) * 100}%` }}
                  className={['bg-brand-blue/50', 'bg-primary', 'bg-[#033CAE]'][i % 3]}
                />
              ))}
            </div>
          )}
          <ul className="flex flex-col gap-2.5 text-sm">
            {planMix.map((m, i) => (
              <li key={m.plan.id} className="flex justify-between">
                <span className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-sm ${['bg-brand-blue/50', 'bg-primary', 'bg-[#033CAE]'][i % 3]}`} />
                  {m.plan.name}
                </span>
                <span className="font-semibold">{m.count} workspaces</span>
              </li>
            ))}
            <li className="flex justify-between border-t border-border pt-2.5 text-muted-foreground">
              <span>In free trial</span>
              <span>{trials.length} workspaces</span>
            </li>
          </ul>
        </Panel>
      </div>
    </>
  )
}
