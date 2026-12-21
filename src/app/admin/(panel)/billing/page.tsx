import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { formatDate, formatInr, loadPlans, loadWorkspaces, renewalText, requestTime} from '@/lib/admin/data'
import { Empty, Kpi, PageHeader, Panel, Pill, StatusPill, Td, Th, type Tone } from '../ui'

export const metadata = { title: 'Subscriptions and payments' }

const PAYMENT_TONE: Record<string, Tone> = { paid: 'good', failed: 'critical', refunded: 'muted', pending: 'warning' }

export default async function BillingPage() {
  await requireAdmin('view')
  const [workspaces, plans, payments] = await Promise.all([
    loadWorkspaces(),
    loadPlans(),
    supabaseAdmin()
      .from('payments')
      .select('id, account_id, invoice_number, amount_paise, status, method, failure_reason, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  const planById = new Map(plans.map((p) => [p.id, p]))
  const nameById = new Map(workspaces.map((w) => [w.id, w.name]))
  const now = requestTime()

  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const rows = payments.data ?? []
  const thisMonth = rows.filter((p) => new Date(p.created_at) >= monthStart)
  const collected = thisMonth.filter((p) => p.status === 'paid').reduce((n, p) => n + p.amount_paise, 0)
  const refunded = thisMonth.filter((p) => p.status === 'refunded').length
  const pastDue = workspaces.filter((w) => w.sub?.status === 'past_due')
  const in7 = now + 7 * 86400000
  const dueSoon = workspaces.filter(
    (w) =>
      w.sub?.status === 'active' &&
      !w.sub.cancelAtPeriodEnd &&
      w.sub.currentPeriodEnd &&
      new Date(w.sub.currentPeriodEnd).getTime() <= in7,
  )
  const subs = workspaces.filter((w) => w.sub && w.sub.status !== 'trialing')

  return (
    <>
      <PageHeader
        title="Subscriptions and payments"
        lead="Paid plans, renewals and payments. Card and UPI payments will flow in automatically once Razorpay is connected."
        actions={
          <a href="https://dashboard.razorpay.com" target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center rounded-[10px] border border-border bg-card px-3.5 text-[13px] font-semibold hover:bg-muted">
            Open Razorpay dashboard
          </a>
        }
      />

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
        <Kpi label="Collected this month" value={formatInr(Math.round(collected / 100))} note={`${thisMonth.filter((p) => p.status === 'paid').length} payments, GST included`} tone="good" />
        <Kpi label="Renewing in the next 7 days" value={String(dueSoon.length)} />
        <Kpi label="Past due" value={String(pastDue.length)} note={pastDue.length ? 'Follow up before grace ends' : 'All up to date'} tone={pastDue.length ? 'critical' : 'muted'} />
        <Kpi label="Refunds this month" value={String(refunded)} />
      </div>

      <Panel title="Past due workspaces" aside="Each keeps working until its grace period ends">
        {pastDue.length === 0 ? (
          <Empty>No failed renewals.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr>
                  <Th className="pl-0">Workspace</Th>
                  <Th>Plan</Th>
                  <Th>Price</Th>
                  <Th>Grace</Th>
                  <Th className="pr-0">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {pastDue.map((w) => {
                  const plan = planById.get(w.sub!.planId)
                  return (
                    <tr key={w.id} className="border-t border-border">
                      <Td className="pl-0 font-semibold">{w.name}</Td>
                      <Td>{plan?.name}</Td>
                      <Td>{plan?.monthlyPriceInr != null ? formatInr(plan.monthlyPriceInr) : 'Not set'}</Td>
                      <Td>{renewalText(w.sub, now)}</Td>
                      <Td className="pr-0 text-right">
                        <Link href={`/admin/customers/${w.id}`} className="font-semibold text-primary hover:underline">
                          Open
                        </Link>
                      </Td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Paid subscriptions" aside={`${subs.length} total`}>
        {subs.length === 0 ? (
          <Empty>No paid subscriptions yet. Everyone is still on a free trial.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr>
                  <Th className="pl-0">Workspace</Th>
                  <Th>Plan</Th>
                  <Th>Status</Th>
                  <Th>Discount</Th>
                  <Th>Renews or ends</Th>
                  <Th className="pr-0">Razorpay</Th>
                </tr>
              </thead>
              <tbody>
                {subs.map((w) => (
                  <tr key={w.id} className="border-t border-border">
                    <Td className="pl-0">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold hover:text-primary">
                        {w.name}
                      </Link>
                    </Td>
                    <Td>{planById.get(w.sub!.planId)?.name}</Td>
                    <Td>
                      <StatusPill status={w.sub!.status} />
                    </Td>
                    <Td>{w.sub!.discountPct ? `${w.sub!.discountPct}%` : '—'}</Td>
                    <Td className="text-muted-foreground">{renewalText(w.sub, now)}</Td>
                    <Td className="pr-0 text-muted-foreground">{w.sub!.razorpaySubscriptionId ?? 'Not linked'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Payments" aside="Latest 50">
        {rows.length === 0 ? (
          <Empty>No payments yet. Once Razorpay is set up, every payment, failure and refund shows here with its GST invoice.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr>
                  <Th className="pl-0">Date</Th>
                  <Th>Workspace</Th>
                  <Th>Invoice</Th>
                  <Th>Amount with GST</Th>
                  <Th>Method</Th>
                  <Th className="pr-0">Status</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <Td className="pl-0 text-muted-foreground">{formatDate(p.created_at)}</Td>
                    <Td className="font-semibold">{nameById.get(p.account_id) ?? '—'}</Td>
                    <Td>{p.invoice_number ?? '—'}</Td>
                    <Td>{formatInr(Math.round(p.amount_paise / 100))}</Td>
                    <Td>{p.method ?? '—'}</Td>
                    <Td className="pr-0">
                      <Pill tone={PAYMENT_TONE[p.status] ?? 'muted'}>{p.status}</Pill>
                      {p.failure_reason && <div className="mt-1 text-xs text-status-critical">{p.failure_reason}</div>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  )
}
