import { metaApiBase } from '@/lib/whatsapp/meta-version'

/** Meta drops server events older than 7 days; we stop a little before. */
export const MAX_EVENT_AGE_MS = 6.5 * 24 * 60 * 60 * 1000
export const MAX_ATTEMPTS = 5

export interface QueuedEvent {
  id: string
  event_name: 'QualifiedLead' | 'Purchase'
  value: number | string | null
  currency: string | null
  event_time: string
  attempts: number
  ctwa_clid: string | null
}

/** One event in Meta's Conversions API format for WhatsApp business messaging. */
export function capiEvent(e: QueuedEvent, wabaId: string) {
  const event: Record<string, unknown> = {
    event_name: e.event_name,
    event_time: Math.floor(new Date(e.event_time).getTime() / 1000),
    event_id: e.id,
    action_source: 'business_messaging',
    messaging_channel: 'whatsapp',
    user_data: { whatsapp_business_account_id: wabaId, ctwa_clid: e.ctwa_clid },
  }
  if (e.event_name === 'Purchase') {
    event.custom_data = { currency: e.currency ?? 'INR', value: Number(e.value ?? 0) }
  }
  return event
}

/** Why an event can't be sent, or null when it can. */
export function skipReason(e: QueuedEvent, now = Date.now()): string | null {
  if (!e.ctwa_clid) return 'No ad click id'
  if (now - new Date(e.event_time).getTime() > MAX_EVENT_AGE_MS) return 'Older than 7 days, Meta no longer accepts it'
  return null
}

/** Short, readable text for a failed Graph call. */
export function graphErrorText(body: unknown, status: number): string {
  const err = (body as { error?: { message?: string; error_user_msg?: string; code?: number } } | null)?.error
  const text = err?.error_user_msg || err?.message || `Meta returned ${status}`
  const hint =
    err?.code === 200 || err?.code === 10 || /permission/i.test(text)
      ? ' Your WhatsApp connection needs the whatsapp_business_manage_events permission.'
      : ''
  return (text + hint).slice(0, 500)
}

async function graph(path: string, token: string, init: RequestInit = {}) {
  const res = await fetch(`${metaApiBase()}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    cache: 'no-store',
  })
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
  return { ok: res.ok, status: res.status, body }
}

function datasetIdFrom(body: Record<string, unknown> | null): string | null {
  if (!body) return null
  const direct = body.id
  if (typeof direct === 'string' && /^\d+$/.test(direct)) return direct
  const list = body.data
  if (Array.isArray(list)) {
    const first = list.find((x) => typeof (x as { id?: unknown })?.id === 'string') as { id: string } | undefined
    if (first && /^\d+$/.test(first.id)) return first.id
  }
  return null
}

/**
 * Finds the WhatsApp Business Account's Meta dataset, creating one if it
 * has none. Returns the dataset id or a readable error.
 */
export async function findOrCreateDataset(
  wabaId: string,
  token: string,
): Promise<{ datasetId: string } | { error: string }> {
  const found = await graph(`${encodeURIComponent(wabaId)}/dataset`, token)
  if (found.ok) {
    const id = datasetIdFrom(found.body)
    if (id) return { datasetId: id }
  }
  const created = await graph(`${encodeURIComponent(wabaId)}/dataset`, token, { method: 'POST' })
  if (created.ok) {
    const id = datasetIdFrom(created.body)
    if (id) return { datasetId: id }
  }
  const failed = created.ok ? found : created
  return { error: graphErrorText(failed.body, failed.status) }
}

/** Sends a batch of events to the dataset. */
export async function sendCapiEvents(
  datasetId: string,
  token: string,
  events: Record<string, unknown>[],
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const res = await graph(`${encodeURIComponent(datasetId)}/events`, token, {
    method: 'POST',
    body: JSON.stringify({ data: events }),
  })
  if (res.ok) return { ok: true }
  return { ok: false, error: graphErrorText(res.body, res.status), status: res.status }
}
