import { ROLE_LABELS, can, isAdminRole, requireAdmin, type AdminRole } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { formatDateTime, loadSettings } from '@/lib/admin/data'
import { ActionForm, SubmitButton } from '../action-form'
import { addAdmin, removeAdmin, resetAdminTwoFactor, saveSettings, updateAdminRole } from '../actions'
import { Empty, PageHeader, Panel, Pill, buttonClass, dangerButtonClass, inputClass, primaryButtonClass } from '../ui'
import { BRAND } from '@/lib/brand'

export const metadata = { title: 'Admin team and settings' }

const PERMISSIONS: { label: string; roles: AdminRole[] }[] = [
  { label: 'See customers, usage and billing', roles: ['super_admin', 'support', 'finance'] },
  { label: 'Add internal notes', roles: ['super_admin', 'support', 'finance'] },
  { label: 'Change plans, limits, trials and discounts', roles: ['super_admin'] },
  { label: 'Suspend or cancel a workspace', roles: ['super_admin'] },
  { label: 'Billing follow-up and refunds', roles: ['super_admin', 'finance'] },
  { label: 'Send announcements', roles: ['super_admin', 'support'] },
  { label: 'Manage the admin team and settings', roles: ['super_admin'] },
]
const ROLES: AdminRole[] = ['super_admin', 'support', 'finance']

export default async function TeamPage() {
  const session = await requireAdmin('view')
  const manage = can(session.role, 'manage_team')
  const db = supabaseAdmin()
  const [{ data: admins }, { data: log }, settings] = await Promise.all([
    db.from('platform_admins').select('user_id, role, created_at').order('created_at'),
    db.from('admin_audit_log').select('id, actor_name, action, details, target_account_id, created_at').order('created_at', { ascending: false }).limit(40),
    loadSettings(),
  ])
  const ids = (admins ?? []).map((a) => a.user_id)
  const [{ data: profiles }, factorLists] = await Promise.all([
    ids.length ? db.from('profiles').select('user_id, full_name, email').in('user_id', ids) : Promise.resolve({ data: [] }),
    Promise.all(ids.map((id) => db.auth.admin.mfa.listFactors({ userId: id }).then((r) => [id, r.data?.factors ?? []] as const))),
  ])
  const profileById = new Map((profiles ?? []).map((p) => [p.user_id, p]))
  const has2fa = new Map(factorLists.map(([id, f]) => [id, f.some((x) => x.status === 'verified')]))
  const accountIds = [...new Set((log ?? []).map((l) => l.target_account_id).filter(Boolean))] as string[]
  const { data: accounts } = accountIds.length
    ? await db.from('accounts').select('id, name').in('id', accountIds)
    : { data: [] as { id: string; name: string }[] }
  const accountName = new Map((accounts ?? []).map((a) => [a.id, a.name]))

  return (
    <>
      <PageHeader title="Admin team and settings" lead="Who can open this panel, what they changed, and platform-wide settings." />

      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr))]">
        <div className="flex flex-col gap-4">
          <Panel title="Admin team" aside="Everyone signs in with a password and an authenticator app">
            {(admins ?? []).map((a) => {
              const p = profileById.get(a.user_id)
              const me = a.user_id === session.user.id
              const role = isAdminRole(a.role) ? a.role : 'support'
              return (
                <div key={a.user_id} className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                      {(p?.full_name || p?.email || '?').slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">
                        {p?.full_name || p?.email || 'Unknown user'}
                        {me && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{p?.email}</div>
                    </div>
                    <Pill tone="muted">{ROLE_LABELS[role]}</Pill>
                    <Pill tone={has2fa.get(a.user_id) ? 'good' : 'warning'}>{has2fa.get(a.user_id) ? '2-step on' : 'Not set up'}</Pill>
                  </div>
                  {manage && (
                    <div className="flex flex-wrap items-center gap-2 pl-[42px]">
                      <ActionForm action={updateAdminRole} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="userId" value={a.user_id} />
                        <label htmlFor={`role-${a.user_id}`} className="sr-only">
                          Role
                        </label>
                        <select id={`role-${a.user_id}`} name="role" defaultValue={role} className={`${inputClass} h-8 text-[13px]`}>
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        <SubmitButton className={`${buttonClass} h-8`}>Save role</SubmitButton>
                      </ActionForm>
                      {!me && (
                        <>
                          <ActionForm action={resetAdminTwoFactor} confirm="Reset this admin's 2-step verification? They will scan a new QR code at their next sign-in.">
                            <input type="hidden" name="userId" value={a.user_id} />
                            <SubmitButton className={`${buttonClass} h-8`}>Reset 2-step</SubmitButton>
                          </ActionForm>
                          <ActionForm action={removeAdmin} confirm="Remove this person from the admin team?">
                            <input type="hidden" name="userId" value={a.user_id} />
                            <SubmitButton className={`${dangerButtonClass} h-8`}>Remove</SubmitButton>
                          </ActionForm>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {manage && (
              <ActionForm action={addAdmin} className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
                <div className="flex min-w-[200px] flex-1 flex-col gap-1.5">
                  <label htmlFor="new-admin-email" className="text-[13px] font-medium">
                    Add an admin by email
                  </label>
                  <input id="new-admin-email" name="email" type="email" required placeholder={`They need a ${BRAND.name} account`} className={inputClass} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="new-admin-role" className="text-[13px] font-medium">
                    Role
                  </label>
                  <select id="new-admin-role" name="role" defaultValue="support" className={inputClass}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <SubmitButton className={primaryButtonClass}>Add admin</SubmitButton>
              </ActionForm>
            )}
          </Panel>

          <Panel title="What each role can do">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="text-muted-foreground">
                    <th scope="col" className="py-2 pr-2 text-left font-medium">
                      Permission
                    </th>
                    {ROLES.map((r) => (
                      <th key={r} scope="col" className="px-2 py-2 font-medium">
                        {ROLE_LABELS[r]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSIONS.map((p) => (
                    <tr key={p.label} className="border-t border-border">
                      <th scope="row" className="py-2.5 pr-2 text-left font-medium">
                        {p.label}
                      </th>
                      {ROLES.map((r) => (
                        <td key={r} className={`px-2 py-2.5 text-center ${p.roles.includes(r) ? 'text-status-good' : 'text-muted-foreground'}`}>
                          {p.roles.includes(r) ? 'Yes' : 'No'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Platform settings">
            <ActionForm action={saveSettings} className="flex flex-col gap-4">
              <fieldset disabled={!manage} className="contents">
                <label className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block text-sm font-semibold">Allow new sign-ups</span>
                    <span className="block text-xs text-muted-foreground">Saved now. The sign-up page will honour it in the next update.</span>
                  </span>
                  <input type="checkbox" name="signupsOpen" defaultChecked={settings.signupsOpen} className="mt-1 h-5 w-5 accent-[var(--color-primary)]" />
                </label>
                <label className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block text-sm font-semibold">Maintenance mode</span>
                    <span className="block text-xs text-muted-foreground">Saved now. Use an announcement to tell customers about downtime.</span>
                  </span>
                  <input type="checkbox" name="maintenanceMode" defaultChecked={settings.maintenanceMode} className="mt-1 h-5 w-5 accent-[var(--color-primary)]" />
                </label>
                <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="inv-name" className="text-[13px] font-medium">
                      Invoices issued by
                    </label>
                    <input id="inv-name" name="invoiceLegalName" defaultValue={settings.invoiceLegalName} className={inputClass} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="inv-gstin" className="text-[13px] font-medium">
                      GSTIN on invoices
                    </label>
                    <input id="inv-gstin" name="invoiceGstin" defaultValue={settings.invoiceGstin ?? ''} placeholder="15 characters" className={inputClass} />
                  </div>
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label htmlFor="inv-address" className="text-[13px] font-medium">
                      Address on invoices
                    </label>
                    <input id="inv-address" name="invoiceAddress" defaultValue={settings.invoiceAddress ?? ''} className={inputClass} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="inv-prefix" className="text-[13px] font-medium">
                      Invoice number prefix
                    </label>
                    <input id="inv-prefix" name="invoicePrefix" defaultValue={settings.invoicePrefix} maxLength={8} className={inputClass} />
                  </div>
                </div>
                {manage && (
                  <div>
                    <SubmitButton className={primaryButtonClass}>Save settings</SubmitButton>
                  </div>
                )}
              </fieldset>
            </ActionForm>
          </Panel>
        </div>

        <Panel title="Audit log" aside="Every admin change. Entries cannot be edited or deleted.">
          {(log ?? []).length === 0 ? (
            <Empty>No admin activity yet.</Empty>
          ) : (
            (log ?? []).map((l) => (
              <div key={l.id} className="flex gap-3 border-t border-border py-2.5 text-[13px] first:border-t-0">
                <span className="w-28 shrink-0 text-muted-foreground">{formatDateTime(l.created_at)}</span>
                <span className="min-w-0">
                  <span className="font-semibold">{l.actor_name}</span> {l.action}
                  {l.target_account_id && accountName.get(l.target_account_id) && (
                    <>
                      {' '}
                      for <span className="font-medium">{accountName.get(l.target_account_id)}</span>
                    </>
                  )}
                </span>
              </div>
            ))
          )}
        </Panel>
      </div>
    </>
  )
}
