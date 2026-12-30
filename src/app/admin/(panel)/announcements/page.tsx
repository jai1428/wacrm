import { can, requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { formatDateTime, requestTime} from '@/lib/admin/data'
import { ActionForm, SubmitButton } from '../action-form'
import { createAnnouncement, endAnnouncement } from '../actions'
import { Empty, PageHeader, Panel, Pill, buttonClass, inputClass, primaryButtonClass, type Tone } from '../ui'
import { BRAND } from '@/lib/brand'

export const metadata = { title: 'Announcements' }

const AUDIENCE: Record<string, string> = { all: 'All workspaces', paying: 'Paying only', trial: 'Trials only' }

export default async function AnnouncementsPage() {
  const session = await requireAdmin('view')
  const canAnnounce = can(session.role, 'announce')
  const { data } = await supabaseAdmin()
    .from('announcements')
    .select('id, title, body, audience, starts_at, ends_at, created_by_name')
    .order('starts_at', { ascending: false })
    .limit(50)
  const rows = data ?? []
  const now = requestTime()
  const state = (a: (typeof rows)[number]): { label: string; tone: Tone; live: boolean } => {
    if (new Date(a.starts_at).getTime() > now) return { label: 'Scheduled', tone: 'info', live: true }
    if (a.ends_at && new Date(a.ends_at).getTime() <= now) return { label: 'Ended', tone: 'muted', live: false }
    return { label: 'Showing now', tone: 'good', live: true }
  }

  return (
    <>
      <PageHeader
        title="Announcements"
        lead={`Messages shown at the top of every page inside customers' ${BRAND.name} app. Each person can dismiss one once they have read it.`}
      />

      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        {canAnnounce && (
          <Panel title="New announcement">
            <ActionForm action={createAnnouncement} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="a-title" className="text-[13px] font-medium">
                  Title
                </label>
                <input id="a-title" name="title" maxLength={120} required placeholder="Scheduled maintenance on 28 December" className={inputClass} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="a-body" className="text-[13px] font-medium">
                  Message
                </label>
                <textarea
                  id="a-body"
                  name="body"
                  rows={4}
                  maxLength={1000}
                  required
                  className="rounded-[10px] border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="a-audience" className="text-[13px] font-medium">
                    Who sees it
                  </label>
                  <select id="a-audience" name="audience" defaultValue="all" className={inputClass}>
                    <option value="all">All workspaces</option>
                    <option value="paying">Paying only</option>
                    <option value="trial">Trials only</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="a-start" className="text-[13px] font-medium">
                    Show from (IST)
                  </label>
                  <input id="a-start" name="startsAt" type="datetime-local" className={inputClass} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="a-end" className="text-[13px] font-medium">
                    Stop showing (IST)
                  </label>
                  <input id="a-end" name="endsAt" type="datetime-local" className={inputClass} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Leave &quot;Show from&quot; empty to show it now, and &quot;Stop showing&quot; empty to keep it until you end it.</p>
              <div>
                <SubmitButton className={primaryButtonClass}>Publish announcement</SubmitButton>
              </div>
            </ActionForm>
          </Panel>
        )}

        <Panel title="All announcements" aside={`${rows.length} total`}>
          {rows.length === 0 ? (
            <Empty>No announcements yet.</Empty>
          ) : (
            rows.map((a) => {
              const s = state(a)
              return (
                <div key={a.id} className="flex flex-col gap-1.5 border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={s.tone}>{s.label}</Pill>
                    <span className="text-sm font-semibold">{a.title}</span>
                  </div>
                  <p className="whitespace-pre-line text-[13px] text-muted-foreground">{a.body}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {AUDIENCE[a.audience]} · from {formatDateTime(a.starts_at)}
                      {a.ends_at ? ` to ${formatDateTime(a.ends_at)}` : ''} · by {a.created_by_name}
                    </span>
                    {canAnnounce && s.live && (
                      <ActionForm action={endAnnouncement} confirm={`Stop showing "${a.title}"?`}>
                        <input type="hidden" name="id" value={a.id} />
                        <SubmitButton className={buttonClass}>End now</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </Panel>
      </div>
    </>
  )
}
