import Link from 'next/link'
import { notFound } from 'next/navigation'
import { can, requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import {
  LIMIT_KEYS,
  effectiveLimit,
  formatDate,
  formatDateTime,
  formatInr,
  formatNumber,
  loadPlans,
  loadWorkspace,
  renewalText,
  timeAgo,
  type LimitKey,
  requestTime,
} from '@/lib/admin/data'
import { ActionForm, SubmitButton } from '../../action-form'
import { WalletPanel } from './wallet-panel'
import { AiPanel } from './ai-panel'
import {
  addNote,
  changePlan,
  removePartnerClient,
  savePartner,
  setPartnerStatus,
  extendDays,
  setDiscount,
  setLimitOverride,
  setStatus,
  toggleCancelAtPeriodEnd,
} from '../../actions'
import {
  Empty,
  Panel,
  Pill,
  StatusPill,
  buttonClass,
  dangerButtonClass,
  inputClass,
  primaryButtonClass,
} from '../../ui'

export const metadata = { title: 'Customer' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin('view')
  const { id } = await params
  if (!UUID.test(id)) notFound()

  const db = supabaseAdmin()
  const [workspace, plans, members, notes, activity, payments, automations, flows, partnerRow, clientOf, partnerClients] = await Promise.all([
    loadWorkspace(id),
    loadPlans(),
    db.from('profiles').select('user_id, full_name, email, account_role, created_at').eq('account_id', id).order('created_at'),
    db.from('admin_notes').select('id, author_name, body, created_at').eq('account_id', id).order('created_at', { ascending: false }).limit(20),
    db.from('admin_audit_log').select('id, actor_name, action, details, created_at').eq('target_account_id', id).order('created_at', { ascending: false }).limit(15),
    db.from('payments').select('id, invoice_number, amount_paise, status, method, created_at').eq('account_id', id).order('created_at', { ascending: false }).limit(10),
    db.from('automations').select('id', { count: 'exact', head: true }).eq('account_id', id).eq('is_active', true),
    db.from('flows').select('id', { count: 'exact', head: true }).eq('account_id', id).eq('status', 'active'),
    db.from('partners').select('display_name, contact_email, contact_phone, discount_pct, max_clients, status').eq('account_id', id).maybeSingle(),
    db.from('partner_clients').select('status, origin, created_at, partner_account_id, partners:partner_account_id(display_name)').eq('client_account_id', id).maybeSingle(),
    db.from('partner_clients').select('client_account_id, status, origin, accounts:client_account_id(name)').eq('partner_account_id', id).order('created_at'),
  ])
  if (!workspace) notFound()

  const sub = workspace.sub
  const plan = sub ? plans.find((p) => p.id === sub.planId) : undefined
  const manage = can(session.role, 'manage_customers')
  const now = requestTime()

  const used: Partial<Record<LimitKey, number>> = {
    seats: workspace.members,
    contacts: workspace.contacts,
    broadcast_messages_per_month: workspace.messagesSent30d,
    automations: automations.count ?? 0,
    flows: flows.count ?? 0,
  }
  const usageRows = LIMIT_KEYS.filter((k) => k.key !== 'ai_credits_per_month').map((k) => {
    const limit = effectiveLimit(workspace, plan, k.key)
    const value = used[k.key] ?? 0
    const overridden = !!sub && k.key in sub.limitOverrides
    const pct = limit ? Math.min(100, Math.round((value / limit) * 100)) : 0
    const label = k.key === 'broadcast_messages_per_month' ? 'Messages sent, last 30 days' : k.label
    return { ...k, label, limit, value, pct, overridden }
  })

  const price = plan?.monthlyPriceInr
  const priceText =
    price == null ? 'Not set yet' : `${formatInr(Math.round(price * (1 - (sub?.discountPct ?? 0) / 100)))} + 18% GST`

  return (
    <>
      <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
        <Link href="/admin/customers" className="text-primary hover:underline">
          Customers
        </Link>{' '}
        <span aria-hidden="true">/</span> {workspace.name}
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[14px] bg-primary/10 text-lg font-extrabold text-primary">
            {workspace.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold leading-8">{workspace.name}</h1>
              <StatusPill status={sub?.status} />
              {plan && <Pill tone="info">{plan.name}</Pill>}
            </div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Owner {workspace.ownerName || '—'} · {workspace.ownerEmail || 'no email'} · Workspace since {formatDate(workspace.createdAt)}
            </p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        <div className="flex flex-col gap-4">
          <Panel title="Subscription">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Plan</dt>
                <dd className="mt-0.5 font-semibold">{plan?.name ?? '—'}, monthly</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Price</dt>
                <dd className="mt-0.5 font-semibold">{priceText}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd className="mt-0.5 font-semibold">{renewalText(sub, now)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Discount</dt>
                <dd className="mt-0.5 font-semibold">{sub?.discountPct ? `${sub.discountPct}%` : 'None'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Razorpay subscription</dt>
                <dd className="mt-0.5 font-semibold">{sub?.razorpaySubscriptionId ?? 'Not linked yet'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Cancels at period end</dt>
                <dd className="mt-0.5 font-semibold">{sub?.cancelAtPeriodEnd ? 'Yes' : 'No'}</dd>
              </div>
              {sub?.suspendedReason && (
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Suspended because</dt>
                  <dd className="mt-0.5 font-semibold">{sub.suspendedReason}</dd>
                </div>
              )}
            </dl>

            {manage && sub && (
              <div className="flex flex-col gap-3 border-t border-border pt-4">
                <ActionForm action={changePlan} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="accountId" value={id} />
                  <label htmlFor="planId" className="w-28 text-[13px] font-medium">
                    Change plan
                  </label>
                  <select id="planId" name="planId" defaultValue={sub.planId} className={inputClass}>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <SubmitButton className={buttonClass}>Save plan</SubmitButton>
                </ActionForm>

                <ActionForm action={extendDays} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="accountId" value={id} />
                  <label htmlFor="days" className="w-28 text-[13px] font-medium">
                    {sub.status === 'trialing' ? 'Extend trial' : 'Extend period'}
                  </label>
                  <input id="days" name="days" type="number" min={1} max={365} defaultValue={7} className={`${inputClass} w-24`} />
                  <span className="text-[13px] text-muted-foreground">days</span>
                  <SubmitButton className={buttonClass}>Extend</SubmitButton>
                </ActionForm>

                <ActionForm action={setDiscount} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="accountId" value={id} />
                  <label htmlFor="discount" className="w-28 text-[13px] font-medium">
                    Discount
                  </label>
                  <input id="discount" name="discount" type="number" min={0} max={100} defaultValue={sub.discountPct} className={`${inputClass} w-24`} />
                  <span className="text-[13px] text-muted-foreground">%</span>
                  <SubmitButton className={buttonClass}>Apply</SubmitButton>
                </ActionForm>

                <div className="flex flex-wrap gap-2">
                  {sub.status !== 'active' && (
                    <ActionForm action={setStatus} confirm={`Mark ${workspace.name} as paying? Use this for customers who paid outside Razorpay.`}>
                      <input type="hidden" name="accountId" value={id} />
                      <input type="hidden" name="status" value="active" />
                      <SubmitButton className={primaryButtonClass}>Mark as paying</SubmitButton>
                    </ActionForm>
                  )}
                  <ActionForm action={toggleCancelAtPeriodEnd}>
                    <input type="hidden" name="accountId" value={id} />
                    <input type="hidden" name="value" value={sub.cancelAtPeriodEnd ? 'false' : 'true'} />
                    <SubmitButton className={buttonClass}>
                      {sub.cancelAtPeriodEnd ? 'Keep renewing' : 'Cancel at period end'}
                    </SubmitButton>
                  </ActionForm>
                </div>
              </div>
            )}
          </Panel>

          <WalletPanel accountId={id} canRecharge={can(session.role, 'billing')} />

          <AiPanel accountId={id} canManage={can(session.role, 'manage_customers')} />

          <Panel title="Usage" aside="Against this workspace's limits">
            {usageRows.map((u) => (
              <div key={u.key} className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-3 text-sm">
                  <span>
                    {u.label}
                    {u.overridden && <span className="ml-2 text-xs font-semibold text-primary">Custom limit</span>}
                  </span>
                  <span className={`font-semibold ${u.pct >= 90 ? 'text-status-warning' : ''}`}>
                    {formatNumber(u.value)} of {u.limit == null ? 'unlimited' : formatNumber(u.limit)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${u.pct >= 90 ? 'bg-status-warning' : 'bg-primary'}`}
                    style={{ width: `${u.limit == null ? 0 : u.pct}%` }}
                  />
                </div>
              </div>
            ))}
            {manage && sub && (
              <details className="border-t border-border pt-3">
                <summary className="cursor-pointer text-[13px] font-semibold text-primary">Set a custom limit for this workspace</summary>
                <ActionForm action={setLimitOverride} className="mt-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="accountId" value={id} />
                  <label htmlFor="limitKey" className="sr-only">
                    Limit
                  </label>
                  <select id="limitKey" name="key" className={inputClass}>
                    {LIMIT_KEYS.map((k) => (
                      <option key={k.key} value={k.key}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="limitValue" className="sr-only">
                    New limit
                  </label>
                  <input id="limitValue" name="value" placeholder="Empty for unlimited" className={`${inputClass} w-40`} />
                  <SubmitButton className={buttonClass}>Set limit</SubmitButton>
                  <button type="submit" name="clear" value="true" className="text-[13px] font-medium text-muted-foreground hover:text-foreground">
                    Back to plan limit
                  </button>
                </ActionForm>
              </details>
            )}
          </Panel>

          <Panel title="WhatsApp connection">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd className={`mt-0.5 font-semibold ${workspace.waStatus === 'connected' ? 'text-status-good' : 'text-status-warning'}`}>
                  {workspace.waStatus === 'connected' ? 'Connected' : 'Not connected'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Phone number ID</dt>
                <dd className="mt-0.5 break-all font-semibold">{workspace.waPhoneNumberId ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Incoming messages</dt>
                <dd className={`mt-0.5 font-semibold ${workspace.waRegisteredAt ? 'text-status-good' : 'text-status-critical'}`}>
                  {workspace.waRegisteredAt ? `Registered ${formatDate(workspace.waRegisteredAt)}` : 'Not registered'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Last message from a customer</dt>
                <dd className="mt-0.5 font-semibold">{timeAgo(workspace.lastInboundAt, now)}</dd>
              </div>
            </dl>
            <Link href="/admin/whatsapp" className="text-[13px] font-semibold text-primary hover:underline">
              Check quality rating on WhatsApp health
            </Link>
          </Panel>

          <PartnerPanel
            id={id}
            manage={manage}
            partner={partnerRow.data}
            clientOf={clientOf.data}
            clients={partnerClients.data ?? []}
          />
        </div>

        <div className="flex flex-col gap-4">
          <Panel title={`Team, ${workspace.members} member${workspace.members === 1 ? '' : 's'}`}>
            {(members.data ?? []).map((m) => (
              <div key={m.user_id} className="flex items-center gap-2.5 border-t border-border py-2 first:border-t-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {(m.full_name || m.email || '?').slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{m.full_name || '—'}</div>
                  <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                </div>
                <span className="text-xs capitalize text-muted-foreground">{m.account_role}</span>
              </div>
            ))}
          </Panel>

          <Panel title="Internal notes" aside="Only the admin team sees these">
            <ActionForm action={addNote} className="flex flex-col gap-2">
              <input type="hidden" name="accountId" value={id} />
              <label htmlFor="note-body" className="sr-only">
                New note
              </label>
              <textarea
                id="note-body"
                name="body"
                rows={3}
                maxLength={4000}
                placeholder="Add a note about this customer"
                className="rounded-[10px] border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div>
                <SubmitButton className={buttonClass}>Save note</SubmitButton>
              </div>
            </ActionForm>
            {(notes.data ?? []).map((n) => (
              <div key={n.id} className="border-t border-border pt-2.5 text-[13px]">
                <span className="font-semibold">{n.author_name}</span>{' '}
                <span className="text-muted-foreground">· {formatDateTime(n.created_at)}</span>
                <p className="mt-1 whitespace-pre-line">{n.body}</p>
              </div>
            ))}
          </Panel>

          <Panel title="Payments">
            {(payments.data ?? []).length === 0 ? (
              <Empty>No payments yet. They appear here once Razorpay is connected.</Empty>
            ) : (
              (payments.data ?? []).map((p) => (
                <div key={p.id} className="flex justify-between gap-3 border-t border-border py-2 text-[13px] first:border-t-0">
                  <span className="text-muted-foreground">{formatDate(p.created_at)}</span>
                  <span>{p.invoice_number ?? '—'}</span>
                  <span className="font-semibold">{formatInr(Math.round(p.amount_paise / 100))}</span>
                  <span className="capitalize">{p.status}</span>
                </div>
              ))
            )}
          </Panel>

          <Panel title="Admin activity">
            {(activity.data ?? []).length === 0 ? (
              <Empty>No admin changes yet.</Empty>
            ) : (
              (activity.data ?? []).map((a) => (
                <div key={a.id} className="flex gap-3 py-1.5 text-[13px]">
                  <span className="w-28 shrink-0 text-muted-foreground">{formatDateTime(a.created_at)}</span>
                  <span>
                    <span className="font-semibold">{a.actor_name}</span> {a.action}
                  </span>
                </div>
              ))
            )}
          </Panel>

          {manage && sub && (
            <Panel title="Danger zone" tone="danger">
              <p className="text-[13px] text-muted-foreground">
                Suspending marks the workspace as suspended so your team can follow up. Its data is kept.
              </p>
              {sub.status === 'suspended' ? (
                <ActionForm action={setStatus} className="flex flex-wrap gap-2">
                  <input type="hidden" name="accountId" value={id} />
                  <input type="hidden" name="status" value="active" />
                  <SubmitButton className={buttonClass}>Lift suspension</SubmitButton>
                </ActionForm>
              ) : (
                <ActionForm
                  action={setStatus}
                  confirm={`Suspend ${workspace.name}?`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input type="hidden" name="accountId" value={id} />
                  <input type="hidden" name="status" value="suspended" />
                  <label htmlFor="reason" className="sr-only">
                    Reason
                  </label>
                  <input id="reason" name="reason" placeholder="Reason, for the team" className={`${inputClass} flex-1`} />
                  <SubmitButton className={dangerButtonClass}>Suspend workspace</SubmitButton>
                </ActionForm>
              )}
              {sub.status !== 'cancelled' && (
                <ActionForm action={setStatus} confirm={`Mark ${workspace.name} as cancelled?`}>
                  <input type="hidden" name="accountId" value={id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <SubmitButton className={dangerButtonClass}>Mark as cancelled</SubmitButton>
                </ActionForm>
              )}
            </Panel>
          )}
        </div>
      </div>
    </>
  )
}

type One<T> = T | T[] | null

function first<T>(v: One<T>): T | null {
  return Array.isArray(v) ? v[0] ?? null : v
}

/** Partner and reseller hub (roadmap #37): make this workspace a partner, or see who manages it. */
function PartnerPanel({
  id,
  manage,
  partner,
  clientOf,
  clients,
}: {
  id: string
  manage: boolean
  partner: { display_name: string; contact_email: string | null; contact_phone: string | null; discount_pct: number; max_clients: number; status: string } | null
  clientOf: { status: string; origin: string; created_at: string; partner_account_id: string; partners: One<{ display_name: string }> } | null
  clients: { client_account_id: string; status: string; origin: string; accounts: One<{ name: string }> }[]
}) {
  if (clientOf) {
    const name = first(clientOf.partners)?.display_name ?? 'a partner'
    return (
      <Panel title="Partner">
        <p className="text-sm">
          {clientOf.status === 'active' ? 'Managed by ' : 'Request pending from '}
          <Link href={`/admin/customers/${clientOf.partner_account_id}`} className="font-semibold text-primary hover:underline">
            {name}
          </Link>
          {clientOf.origin === 'created' ? ', who set up this workspace' : ''} since {formatDate(clientOf.created_at)}.
        </p>
        {manage && (
          <ActionForm action={removePartnerClient} confirm={`Remove ${name} as this workspace's partner?`}>
            <input type="hidden" name="accountId" value={id} />
            <SubmitButton className={buttonClass}>Remove partner link</SubmitButton>
          </ActionForm>
        )}
      </Panel>
    )
  }

  const active = clients.filter((c) => c.status === 'active')
  return (
    <Panel title="Partner" aside={partner ? (partner.status === 'active' ? 'Active partner' : 'Paused') : 'Agencies and resellers'}>
      {!partner && (
        <p className="text-sm text-muted-foreground">
          Make this workspace a partner to let its owners and admins set up and manage client workspaces from a Clients page.
        </p>
      )}
      {manage && (
        <ActionForm action={savePartner} className="grid gap-2 sm:grid-cols-2">
          <input type="hidden" name="accountId" value={id} />
          <label className="flex flex-col gap-1 text-[13px] font-medium sm:col-span-2">
            Partner name customers see
            <input name="displayName" required maxLength={80} defaultValue={partner?.display_name ?? ''} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            Discount on list prices, %
            <input name="discount" type="number" min={0} max={90} defaultValue={partner?.discount_pct ?? 0} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            Client limit
            <input name="maxClients" type="number" min={1} max={1000} defaultValue={partner?.max_clients ?? 25} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            Contact email for clients
            <input name="contactEmail" type="email" defaultValue={partner?.contact_email ?? ''} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">
            Contact phone for clients
            <input name="contactPhone" defaultValue={partner?.contact_phone ?? ''} className={inputClass} />
          </label>
          <div className="sm:col-span-2">
            <SubmitButton className={primaryButtonClass}>{partner ? 'Save partner details' : 'Make partner'}</SubmitButton>
          </div>
        </ActionForm>
      )}
      {partner && manage && (
        <ActionForm action={setPartnerStatus} confirm={partner.status === 'active' ? 'Pause this partner? Their clients keep working; the partner loses the Clients page.' : undefined}>
          <input type="hidden" name="accountId" value={id} />
          <input type="hidden" name="status" value={partner.status === 'active' ? 'paused' : 'active'} />
          <SubmitButton className={buttonClass}>{partner.status === 'active' ? 'Pause partner' : 'Resume partner'}</SubmitButton>
        </ActionForm>
      )}
      {partner && (
        <div className="text-sm">
          <p className="font-semibold">
            Clients, {active.length} of {partner.max_clients}
          </p>
          {active.length === 0 ? (
            <Empty>No clients yet.</Empty>
          ) : (
            <ul className="mt-1 space-y-1">
              {active.map((c) => (
                <li key={c.client_account_id}>
                  <Link href={`/admin/customers/${c.client_account_id}`} className="text-primary hover:underline">
                    {first(c.accounts)?.name ?? c.client_account_id}
                  </Link>
                  <span className="text-muted-foreground">{c.origin === 'created' ? ', set up by partner' : ', linked'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  )
}
