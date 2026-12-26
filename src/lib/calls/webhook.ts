// WhatsApp Calling (roadmap #33): read the `calls` webhook field.
// Pure, so it is easy to test with the payloads Meta documents.
//
//   value.calls[]    { id, from, to, event: 'connect' | 'terminate', timestamp,
//                      direction: 'USER_INITIATED' | 'BUSINESS_INITIATED',
//                      session?: { sdp_type, sdp }, status?, start_time?,
//                      end_time?, duration? }
//   value.statuses[] { id, type: 'call', status: 'RINGING' | 'ACCEPTED' | 'REJECTED',
//                      timestamp, recipient_id }
//   value.contacts[] { profile: { name }, wa_id }

export type CallEvent =
  | {
      kind: 'connect'
      callId: string
      phoneNumberId: string | null
      direction: 'inbound' | 'outbound'
      customerNumber: string | null
      customerName: string | null
      sdpType: 'offer' | 'answer' | null
      sdp: string | null
      at: string
    }
  | {
      kind: 'terminate'
      callId: string
      phoneNumberId: string | null
      direction: 'inbound' | 'outbound'
      failed: boolean
      startedAt: string | null
      endedAt: string | null
      durationSec: number | null
      error: string | null
      at: string
    }
  | {
      kind: 'status'
      callId: string
      phoneNumberId: string | null
      status: 'ringing' | 'accepted' | 'rejected'
      at: string
    }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null)

function iso(ts: unknown): string | null {
  const n = typeof ts === 'number' ? ts : typeof ts === 'string' ? Number(ts) : NaN
  if (!Number.isFinite(n) || n <= 0) return null
  return new Date(n < 1e12 ? n * 1000 : n).toISOString()
}

export function parseCallsChange(value: unknown): CallEvent[] {
  if (!isObj(value)) return []
  const phoneNumberId = isObj(value.metadata) ? str(value.metadata.phone_number_id) : null
  const contacts = Array.isArray(value.contacts) ? value.contacts.filter(isObj) : []
  const nameFor = (waId: string | null) => {
    const c = contacts.find((x) => str(x.wa_id) === waId) ?? contacts[0]
    return c && isObj(c.profile) ? str(c.profile.name) : null
  }
  const out: CallEvent[] = []

  for (const c of Array.isArray(value.calls) ? value.calls : []) {
    if (!isObj(c)) continue
    const callId = str(c.id)
    if (!callId) continue
    const direction = c.direction === 'BUSINESS_INITIATED' ? 'outbound' : 'inbound'
    const customerNumber = direction === 'inbound' ? str(c.from) : str(c.to)
    const at = iso(c.timestamp) ?? new Date().toISOString()
    if (c.event === 'connect') {
      const session = isObj(c.session) ? c.session : null
      const sdpType = session?.sdp_type === 'offer' || session?.sdp_type === 'answer' ? session.sdp_type : null
      out.push({
        kind: 'connect',
        callId,
        phoneNumberId,
        direction,
        customerNumber,
        customerName: nameFor(customerNumber),
        sdpType,
        sdp: session ? str(session.sdp) : null,
        at,
      })
    } else if (c.event === 'terminate') {
      const errors = Array.isArray(c.errors) ? c.errors : isObj(c.errors) ? [c.errors] : []
      const first = errors.find(isObj)
      const duration = typeof c.duration === 'number' ? c.duration : typeof c.duration === 'string' ? Number(c.duration) : NaN
      out.push({
        kind: 'terminate',
        callId,
        phoneNumberId,
        direction,
        failed: c.status === 'FAILED',
        startedAt: iso(c.start_time),
        endedAt: iso(c.end_time),
        durationSec: Number.isFinite(duration) ? Math.round(duration) : null,
        error: first ? (str(first.message) ?? str(first.title)) : null,
        at,
      })
    }
  }

  for (const s of Array.isArray(value.statuses) ? value.statuses : []) {
    if (!isObj(s) || s.type !== 'call') continue
    const callId = str(s.id)
    const status = String(s.status ?? '').toUpperCase()
    if (!callId || !['RINGING', 'ACCEPTED', 'REJECTED'].includes(status)) continue
    out.push({
      kind: 'status',
      callId,
      phoneNumberId,
      status: status.toLowerCase() as 'ringing' | 'accepted' | 'rejected',
      at: iso(s.timestamp) ?? new Date().toISOString(),
    })
  }
  return out
}

/** What a finished call is called in the log. */
export function endedStatus(
  current: string,
  ev: { failed: boolean; startedAt: string | null; durationSec: number | null },
  direction: 'inbound' | 'outbound'
): 'completed' | 'missed' | 'rejected' | 'failed' {
  if (current === 'rejected') return 'rejected'
  if (ev.startedAt || (ev.durationSec ?? 0) > 0) return 'completed'
  if (ev.failed) return 'failed'
  // Unanswered: a missed call for incoming, "no answer" for outgoing.
  void direction
  return 'missed'
}

/** 1:05, 12:00, 1:02:03 */
export function formatCallDuration(sec: number | null | undefined): string {
  if (!sec || sec < 0) return '0:00'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}
