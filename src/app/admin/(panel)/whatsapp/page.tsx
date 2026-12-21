import Link from 'next/link'
import { requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWorkspaces, timeAgo, type Workspace, requestTime} from '@/lib/admin/data'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getPhoneNumberHealth } from '@/lib/whatsapp/meta-api'
import { parseMessagingLimit, parseQualityRating, type MessagingLimit, type QualityRating } from '@/lib/whatsapp/phone-health'
import { Empty, Kpi, PageHeader, Panel, Pill, Td, Th, type Tone } from '../ui'

export const metadata = { title: 'WhatsApp health' }

interface Health {
  ok: boolean
  phone: string | null
  quality: QualityRating
  limit: MessagingLimit | null
  error?: string
}

const QUALITY: Record<QualityRating, { label: string; className: string }> = {
  GREEN: { label: 'High', className: 'text-status-good' },
  YELLOW: { label: 'Medium', className: 'text-status-warning' },
  RED: { label: 'Low', className: 'text-status-critical' },
  UNKNOWN: { label: 'Unknown', className: 'text-muted-foreground' },
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Meta did not answer in time')), ms))])
}

/** Asks Meta for each connected number's quality and limit, 5 at a time. */
async function checkNumbers(workspaces: Workspace[]): Promise<Map<string, Health>> {
  const connected = workspaces.filter((w) => w.waStatus === 'connected' && w.waPhoneNumberId)
  const result = new Map<string, Health>()
  if (!connected.length) return result
  const { data: configs } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id, phone_number_id, access_token')
    .in('account_id', connected.map((w) => w.id))
  const queue = [...(configs ?? [])]
  async function worker() {
    for (let c = queue.shift(); c; c = queue.shift()) {
      try {
        const info = await withTimeout(
          getPhoneNumberHealth({ phoneNumberId: c.phone_number_id, accessToken: decrypt(c.access_token) }),
          6000,
        )
        result.set(c.account_id, {
          ok: true,
          phone: info.display_phone_number ?? null,
          quality: parseQualityRating(info.quality_rating),
          limit: parseMessagingLimit(info.whatsapp_business_manager_messaging_limit),
        })
      } catch (err) {
        result.set(c.account_id, {
          ok: false,
          phone: null,
          quality: 'UNKNOWN',
          limit: null,
          error: err instanceof Error ? err.message.slice(0, 160) : 'Lookup failed',
        })
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker))
  return result
}

function limitText(limit: MessagingLimit | null): string {
  if (!limit) return '—'
  if (limit.kind === 'unlimited') return 'Unlimited'
  return `${limit.perDay.toLocaleString('en-IN')} a day`
}

export default async function WhatsAppHealthPage() {
  await requireAdmin('view')
  const workspaces = (await loadWorkspaces()).filter((w) => w.sub?.status !== 'cancelled')
  const health = await checkNumbers(workspaces)
  const now = requestTime()

  type Row = { w: Workspace; h?: Health; problem: string; tone: Tone; rank: number }
  const rows: Row[] = workspaces.map((w) => {
    const h = health.get(w.id)
    if (w.waStatus !== 'connected') return { w, h, problem: 'Not connected', tone: 'warning', rank: 3 }
    if (h && !h.ok) return { w, h, problem: 'Meta lookup failed', tone: 'critical', rank: 0 }
    if (!w.waRegisteredAt) return { w, h, problem: 'Incoming messages off', tone: 'critical', rank: 1 }
    if (h?.quality === 'RED') return { w, h, problem: 'Quality low', tone: 'critical', rank: 1 }
    if (h?.quality === 'YELLOW') return { w, h, problem: 'Quality medium', tone: 'warning', rank: 2 }
    return { w, h, problem: 'Healthy', tone: 'good', rank: 4 }
  })
  rows.sort((a, b) => a.rank - b.rank)

  const count = (pred: (r: Row) => boolean) => rows.filter(pred).length
  const connected = count((r) => r.w.waStatus === 'connected')

  return (
    <>
      <PageHeader
        title="WhatsApp health"
        lead="Every number connected to Metawox, its quality rating from Meta and whether messages are coming in. Checked live each time you open this page."
      />

      <Panel>
        <div className="grid gap-4 text-sm [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
          <div>
            <p className="text-xs text-muted-foreground">Meta app</p>
            <p className="mt-1 font-semibold">Wox CRM · Live</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Growwlisting business portfolio</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Webhook address</p>
            <p className="mt-1 font-semibold">metawox.com/api/whatsapp/webhook</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Messages, template status and quality updates</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Tech Provider and Embedded Signup</p>
            <p className="mt-1 font-semibold text-status-warning">Not applied yet</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Needed for one-click number connection</p>
          </div>
        </div>
      </Panel>

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
        <Kpi label="Connected numbers" value={String(connected)} />
        <Kpi label="Quality high" value={String(count((r) => r.h?.quality === 'GREEN'))} tone="good" />
        <Kpi label="Quality medium or low" value={String(count((r) => r.h?.quality === 'YELLOW' || r.h?.quality === 'RED'))} />
        <Kpi label="Incoming messages off" value={String(count((r) => r.w.waStatus === 'connected' && !r.w.waRegisteredAt))} />
        <Kpi label="Not connected" value={String(count((r) => r.w.waStatus !== 'connected'))} />
      </div>

      <Panel title="Numbers, problems first">
        {rows.length === 0 ? (
          <Empty>No workspaces yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse">
              <thead>
                <tr>
                  <Th className="pl-0">Workspace and number</Th>
                  <Th>Problem</Th>
                  <Th>Quality</Th>
                  <Th>Daily limit</Th>
                  <Th>Last message from a customer</Th>
                  <Th className="pr-0">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ w, h, problem, tone }) => (
                  <tr key={w.id} className="border-t border-border">
                    <Td className="pl-0">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold hover:text-primary">
                        {w.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">{h?.phone ?? (w.waStatus === 'connected' ? w.waPhoneNumberId : 'No number yet')}</div>
                    </Td>
                    <Td>
                      <Pill tone={tone}>{problem}</Pill>
                      {h?.error && <div className="mt-1 max-w-[260px] text-xs text-status-critical">{h.error}</div>}
                    </Td>
                    <Td>{h ? <span className={`font-semibold ${QUALITY[h.quality].className}`}>{QUALITY[h.quality].label}</span> : '—'}</Td>
                    <Td>{limitText(h?.limit ?? null)}</Td>
                    <Td className="text-muted-foreground">{w.waStatus === 'connected' ? timeAgo(w.lastInboundAt, now) : '—'}</Td>
                    <Td className="pr-0 text-right">
                      <Link href={`/admin/customers/${w.id}`} className="font-semibold text-primary hover:underline">
                        Open<span className="sr-only"> {w.name}</span>
                      </Link>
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
