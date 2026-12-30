import Link from 'next/link'
import { Search } from 'lucide-react'
import { requireAdmin } from '@/lib/admin/auth'
import {
  STATUS_LABELS,
  effectiveLimit,
  formatNumber,
  loadPlans,
  loadWorkspaces,
  renewalText,
  type SubscriptionStatus,
  requestTime,
} from '@/lib/admin/data'
import { Empty, PageHeader, StatusPill, Td, Th, inputClass, primaryButtonClass } from '../ui'
import { BRAND } from '@/lib/brand'

export const metadata = { title: 'Customers' }

const PAGE_SIZE = 25
const FILTERS: (SubscriptionStatus | 'all')[] = ['all', 'active', 'trialing', 'past_due', 'suspended', 'cancelled']

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>
}) {
  await requireAdmin('view')
  const sp = await searchParams
  const q = (sp.q ?? '').trim().toLowerCase()
  const status = (FILTERS as string[]).includes(sp.status ?? '') ? (sp.status as SubscriptionStatus | 'all') : 'all'
  const page = Math.max(1, Number(sp.page) || 1)

  const [all, plans] = await Promise.all([loadWorkspaces(), loadPlans()])
  const planById = new Map(plans.map((p) => [p.id, p]))
  const counts = Object.fromEntries(
    FILTERS.map((f) => [f, f === 'all' ? all.length : all.filter((w) => w.sub?.status === f).length]),
  ) as Record<string, number>

  const filtered = all.filter((w) => {
    if (status !== 'all' && w.sub?.status !== status) return false
    if (!q) return true
    return [w.name, w.ownerName, w.ownerEmail, w.waPhoneNumberId].some((v) => v?.toLowerCase().includes(q))
  })
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const now = requestTime()

  const link = (next: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    const merged = { q: sp.q, status: status === 'all' ? undefined : status, ...next }
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== '' && v !== 'all') params.set(k, String(v))
    const s = params.toString()
    return `/admin/customers${s ? `?${s}` : ''}`
  }

  return (
    <>
      <PageHeader title="Customers" lead={`Every workspace on ${BRAND.name}, with its plan, WhatsApp connection and usage.`} />

      <div className="flex flex-wrap items-center gap-3">
        <form action="/admin/customers" method="get" className="flex min-w-[280px] flex-1 gap-2">
          {status !== 'all' && <input type="hidden" name="status" value={status} />}
          <label className="relative flex-1">
            <span className="sr-only">Search customers</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              name="q"
              defaultValue={sp.q ?? ''}
              placeholder="Search by workspace, owner or email"
              className={`${inputClass} w-full pl-9`}
            />
          </label>
          <button type="submit" className={primaryButtonClass}>
            Search
          </button>
        </form>
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const on = f === status
            return (
              <Link
                key={f}
                href={link({ status: f, page: undefined })}
                aria-current={on ? 'true' : undefined}
                className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold ${
                  on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-muted'
                }`}
              >
                {f === 'all' ? 'All' : STATUS_LABELS[f]} <span className="font-medium opacity-75">{counts[f]}</span>
              </Link>
            )
          })}
        </nav>
      </div>

      {rows.length === 0 ? (
        <Empty>{all.length === 0 ? 'No workspaces yet.' : 'No workspaces match. Try another search or filter.'}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
          <table className="w-full min-w-[960px] border-collapse">
            <thead className="bg-muted/50">
              <tr>
                <Th className="pl-4">Workspace</Th>
                <Th>Plan</Th>
                <Th>Status</Th>
                <Th>Team</Th>
                <Th>Messages, 30 days</Th>
                <Th>WhatsApp</Th>
                <Th>Renews or ends</Th>
                <Th className="pr-4">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const plan = w.sub ? planById.get(w.sub.planId) : undefined
                const seats = effectiveLimit(w, plan, 'seats')
                return (
                  <tr key={w.id} className="border-t border-border hover:bg-muted/30">
                    <Td className="pl-4">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold hover:text-primary">
                        {w.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {[w.ownerName, w.ownerEmail].filter(Boolean).join(' · ')}
                      </div>
                    </Td>
                    <Td>{plan?.name ?? '—'}</Td>
                    <Td>
                      <StatusPill status={w.sub?.status} />
                    </Td>
                    <Td>
                      {w.members}
                      {seats != null ? ` of ${seats}` : ''}
                    </Td>
                    <Td>{formatNumber(w.messagesSent30d)}</Td>
                    <Td>
                      {w.waStatus === 'connected' ? (
                        <span className={w.waRegisteredAt ? 'text-status-good' : 'text-status-critical'}>
                          {w.waRegisteredAt ? 'Connected' : 'Inbound not registered'}
                        </span>
                      ) : (
                        <span className="text-status-warning">Not connected</span>
                      )}
                    </Td>
                    <Td className="text-muted-foreground">{renewalText(w.sub, now)}</Td>
                    <Td className="pr-4 text-right">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold text-primary hover:underline">
                        Open<span className="sr-only"> {w.name}</span>
                      </Link>
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted-foreground">
        <span>
          {filtered.length === 0
            ? 'No results'
            : `Showing ${(page - 1) * PAGE_SIZE + 1} to ${Math.min(page * PAGE_SIZE, filtered.length)} of ${filtered.length} workspaces`}
        </span>
        <div className="flex gap-1.5">
          {page > 1 && (
            <Link href={link({ page: page - 1 })} className="rounded-[10px] border border-border bg-card px-3 py-1.5 font-semibold text-foreground">
              Previous
            </Link>
          )}
          {page < pages && (
            <Link href={link({ page: page + 1 })} className="rounded-[10px] border border-border bg-card px-3 py-1.5 font-semibold text-foreground">
              Next
            </Link>
          )}
        </div>
      </div>
    </>
  )
}
