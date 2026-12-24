/**
 * Incoming webhooks (roadmap #29): any outside tool (Pabbly, Zapier,
 * Make, n8n, a website form, Google Sheets) posts JSON to a workspace's
 * secret URL; the workspace maps fields once, and every request then
 * creates or updates a contact and can send an approved template.
 */

export type ParamSource =
  | { kind: 'path'; path: string }
  | { kind: 'text'; text: string }
  | { kind: 'name' }
  // Bookings (roadmap #31)
  | { kind: 'booking_time' }
  | { kind: 'booking_title' }
  | { kind: 'booking_link' }
  // Shipping updates (roadmap #27)
  | { kind: 'ship_order' }
  | { kind: 'ship_awb' }
  | { kind: 'ship_courier' }
  | { kind: 'ship_status' }
  | { kind: 'ship_eta' }
  | { kind: 'ship_link' }
  // Store orders and carts (roadmap #26): order_number, cart_link, ...
  | { kind: 'store'; key: string };

/** Values for the ship_* variables. */
export interface ShipContext {
  order: string
  awb: string
  courier: string
  status: string
  eta: string
  link: string
}

export interface TemplateChoice {
  id: string
  name: string
  language: string
  params: ParamSource[]
}

/** Requests that are bookings (Calendly, Cal.com, a booking form) and their reminders. */
export interface BookingConfig {
  id_path?: string
  start_path?: string
  title_path?: string
  link_path?: string
  /** A field whose value says the booking was cancelled, e.g. event = invitee.canceled. */
  cancel_path?: string
  cancel_values: string[]
  time_zone: string
  reminders: { minutes_before: number; template: TemplateChoice }[]
}

export const BOOKING_TIME_ZONES = [
  { id: 'Asia/Kolkata', label: 'India (IST)' },
  { id: 'Asia/Dubai', label: 'UAE (GST)' },
  { id: 'Asia/Singapore', label: 'Singapore' },
  { id: 'Europe/London', label: 'UK' },
  { id: 'America/New_York', label: 'US Eastern' },
  { id: 'America/Los_Angeles', label: 'US Pacific' },
  { id: 'Australia/Sydney', label: 'Sydney' },
] as const

export interface HookMapping {
  phone?: string
  name?: string
  email?: string
  /** Added to 10-digit numbers without a country code. */
  country_code: string
  fields: { path: string; field_id: string }[]
  tag_names: string[]
  template: TemplateChoice | null
  booking?: BookingConfig
  /** Shipping updates (roadmap #27): phone becomes optional. */
  shipping?: unknown
  /** Shopify / WooCommerce (roadmap #26): phone is read from the order. */
  store?: unknown
}

export const EMPTY_MAPPING: HookMapping = { country_code: '91', fields: [], tag_names: [], template: null }

export function asMapping(raw: unknown): HookMapping {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Partial<HookMapping>
  return {
    phone: typeof m.phone === 'string' && m.phone ? m.phone : undefined,
    name: typeof m.name === 'string' && m.name ? m.name : undefined,
    email: typeof m.email === 'string' && m.email ? m.email : undefined,
    country_code: typeof m.country_code === 'string' && /^\d{1,4}$/.test(m.country_code) ? m.country_code : '91',
    fields: Array.isArray(m.fields) ? m.fields.filter((f) => f && typeof f.path === 'string' && typeof f.field_id === 'string') : [],
    tag_names: Array.isArray(m.tag_names) ? m.tag_names.filter((t): t is string => typeof t === 'string' && t.trim() !== '') : [],
    template: m.template && typeof m.template === 'object' && typeof m.template.name === 'string' ? m.template : null,
    booking: asBooking(m.booking),
    shipping: m.shipping && typeof m.shipping === 'object' ? m.shipping : undefined,
    store: m.store && typeof m.store === 'object' ? m.store : undefined,
  }
}

function asBooking(raw: unknown): BookingConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const b = raw as Partial<BookingConfig>
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  return {
    id_path: str(b.id_path),
    start_path: str(b.start_path),
    title_path: str(b.title_path),
    link_path: str(b.link_path),
    cancel_path: str(b.cancel_path),
    cancel_values: Array.isArray(b.cancel_values) ? b.cancel_values.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [],
    time_zone: typeof b.time_zone === 'string' && b.time_zone ? b.time_zone : 'Asia/Kolkata',
    reminders: Array.isArray(b.reminders)
      ? b.reminders.filter(
          (r) => r && Number.isFinite(r.minutes_before) && r.minutes_before >= 5 && r.minutes_before <= 7 * 24 * 60 && r.template && typeof r.template.name === 'string',
        )
      : [],
  }
}

export interface ResolvedBooking {
  externalId: string
  startAt: string | null
  title: string
  link: string
  canceled: boolean
  problem: string | null
}

/** Reads the booking out of a request. */
export function resolveBooking(payload: unknown, b: BookingConfig, fallbackId: string): ResolvedBooking {
  const rawStart = getPath(payload, b.start_path)
  const t = rawStart ? Date.parse(rawStart) : NaN
  const cancelValue = getPath(payload, b.cancel_path).toLowerCase()
  const canceled = !!cancelValue && b.cancel_values.some((v) => v.trim().toLowerCase() === cancelValue)
  const link = getPath(payload, b.link_path)
  let problem: string | null = null
  if (!canceled && !b.start_path) problem = 'Choose which field holds the booking time.'
  else if (!canceled && !rawStart) problem = `No booking time in "${b.start_path}".`
  else if (!canceled && Number.isNaN(t)) problem = `"${rawStart}" isn't a date and time.`
  return {
    externalId: (getPath(payload, b.id_path) || fallbackId).slice(0, 500),
    startAt: Number.isNaN(t) ? null : new Date(t).toISOString(),
    title: getPath(payload, b.title_path).slice(0, 200),
    link: /^https?:\/\//i.test(link) ? link.slice(0, 1000) : '',
    canceled,
    problem,
  }
}

/** "Fri, 27 Dec, 4:30 pm" in the booking's time zone. */
export function formatBookingTime(iso: string | null, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone }).format(d)
  } catch {
    return d.toISOString()
  }
}

export interface BookingContext {
  time: string
  title: string
  link: string
}

/** Template variables for a template, from the request and the booking. */
export function resolveParams(
  payload: unknown,
  params: ParamSource[],
  name: string,
  booking?: BookingContext,
  ship?: ShipContext,
  store?: Record<string, string>,
): string[] {
  return params.map((p) => {
    let v = ''
    switch (p.kind) {
      case 'text':
        v = p.text.trim()
        break
      case 'name':
        v = name.split(/\s+/)[0] ?? ''
        break
      case 'path':
        v = getPath(payload, p.path)
        break
      case 'booking_time':
        v = booking?.time ?? ''
        break
      case 'booking_title':
        v = booking?.title ?? ''
        break
      case 'booking_link':
        v = booking?.link ?? ''
        break
      case 'ship_order':
        v = ship?.order ?? ''
        break
      case 'ship_awb':
        v = ship?.awb ?? ''
        break
      case 'ship_courier':
        v = ship?.courier ?? ''
        break
      case 'ship_status':
        v = ship?.status ? ship.status.charAt(0) + ship.status.slice(1).toLowerCase() : ''
        break
      case 'ship_eta':
        v = ship?.eta ?? ''
        break
      case 'ship_link':
        v = ship?.link ?? ''
        break
      case 'store':
        v = store?.[p.key] ?? ''
        break
    }
    // Meta rejects an empty variable; a dash keeps the message readable.
    return (v || '-').replace(/\s*\n\s*/g, ' ').slice(0, 1000)
  })
}

/** When each reminder is due; reminders already past (or within 2 minutes) are left out. */
export function reminderTimes(startAt: string, reminders: BookingConfig['reminders'], now = Date.now()) {
  const start = Date.parse(startAt)
  return reminders
    .map((r, index) => ({ index, sendAt: new Date(start - r.minutes_before * 60_000).toISOString() }))
    .filter((r) => Date.parse(r.sendAt) > now + 2 * 60_000)
}

/** Settings that fit Calendly's webhook data (invitee.created / invitee.canceled). */
export const CALENDLY_PRESET = {
  phone: 'payload.text_reminder_number',
  name: 'payload.name',
  email: 'payload.email',
  booking: {
    id_path: 'payload.uri',
    start_path: 'payload.scheduled_event.start_time',
    title_path: 'payload.scheduled_event.name',
    link_path: 'payload.scheduled_event.location.join_url',
    cancel_path: 'event',
    cancel_values: ['invitee.canceled'],
    time_zone: 'Asia/Kolkata',
    reminders: [],
  } satisfies BookingConfig,
}

const MAX_DEPTH = 6
const MAX_FIELDS = 200

/** Every value in a payload with its path, e.g. `data.customer.phone` or `items.0.name`. */
export function flattenPayload(payload: unknown): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = []
  const walk = (v: unknown, path: string, depth: number) => {
    if (out.length >= MAX_FIELDS) return
    if (v === null || v === undefined) return
    if (typeof v === 'object') {
      if (depth >= MAX_DEPTH) return
      const entries = Array.isArray(v) ? v.slice(0, 20).map((x, i) => [String(i), x] as const) : Object.entries(v as Record<string, unknown>)
      for (const [k, child] of entries) walk(child, path ? `${path}.${k}` : k, depth + 1)
      return
    }
    out.push({ path, value: String(v).slice(0, 500) })
  }
  walk(payload, '', 0)
  return out.filter((f) => f.path)
}

/** The value at a dotted path, as text; '' when missing. */
export function getPath(payload: unknown, path: string | undefined): string {
  if (!path) return ''
  let cur: unknown = payload
  for (const key of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return ''
    cur = (cur as Record<string, unknown>)[key]
  }
  if (cur === null || cur === undefined || typeof cur === 'object') return ''
  return String(cur).trim()
}

/**
 * Turns what people type into +<country><number>: "98765 43210",
 * "098765-43210", "919876543210" and "+91 98765 43210" all become
 * +919876543210 with country code 91. Null when it can't be a number.
 */
export function normalizePhone(raw: string, countryCode = '91'): string | null {
  const s = raw.trim()
  if (!s) return null
  const plus = s.startsWith('+') || s.startsWith('00')
  let digits = s.replace(/\D/g, '')
  if (s.startsWith('00')) digits = digits.slice(2)
  if (plus) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) return `+${countryCode}${digits}`
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`
  return null
}

/** How many {{n}} variables a template body has. */
export function templateVarCount(body: string | null | undefined): number {
  let max = 0
  for (const m of (body ?? '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]))
  return max
}

export interface ResolvedRequest {
  phone: string | null
  name: string
  email: string
  fields: { field_id: string; value: string }[]
  params: string[]
  problem: string | null
}

/** Applies a mapping to one request. */
export function resolveRequest(payload: unknown, mapping: HookMapping, booking?: BookingContext): ResolvedRequest {
  const rawPhone = getPath(payload, mapping.phone)
  const phone = normalizePhone(rawPhone, mapping.country_code)
  const name = getPath(payload, mapping.name).slice(0, 120)
  const email = getPath(payload, mapping.email).slice(0, 200)
  const fields = mapping.fields
    .map((f) => ({ field_id: f.field_id, value: getPath(payload, f.path) }))
    .filter((f) => f.value)
  const params = resolveParams(payload, mapping.template?.params ?? [], name, booking)
  let problem: string | null = null
  if (!mapping.phone) problem = 'Choose which field holds the phone number.'
  else if (!rawPhone) problem = `No phone number in "${mapping.phone}".`
  else if (!phone) problem = `"${rawPhone}" isn't a phone number.`
  return { phone, name, email, fields, params, problem }
}

/** Reads a request body: JSON, a web form, or plain key=value text. */
export function parseBody(text: string, contentType: string | null): unknown {
  const t = text.trim()
  if (!t) return {}
  if ((contentType ?? '').includes('json') || t.startsWith('{') || t.startsWith('[')) {
    try {
      return JSON.parse(t)
    } catch {
      return { raw: t.slice(0, 2000) }
    }
  }
  if ((contentType ?? '').includes('form-urlencoded') || /^[\w.%-]+=/.test(t)) {
    return Object.fromEntries(new URLSearchParams(t))
  }
  return { raw: t.slice(0, 2000) }
}

/** Guesses the phone, name and email fields of a first sample, to save clicks. */
export function guessMapping(sample: unknown): Partial<HookMapping> {
  const flat = flattenPayload(sample)
  const find = (re: RegExp, test?: (v: string) => boolean) =>
    flat.find((f) => re.test(f.path.split('.').pop() ?? '') && (!test || test(f.value)))?.path
  return {
    phone: find(/phone|mobile|whatsapp|contact.?(no|number)|^tel/i, (v) => v.replace(/\D/g, '').length >= 10),
    name: find(/^(full_?name|name|first_?name|customer_?name)$/i),
    email: find(/e-?mail/i, (v) => v.includes('@')),
  }
}
