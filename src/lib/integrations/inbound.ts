/**
 * Incoming webhooks (roadmap #29): any outside tool (Pabbly, Zapier,
 * Make, n8n, a website form, Google Sheets) posts JSON to a workspace's
 * secret URL; the workspace maps fields once, and every request then
 * creates or updates a contact and can send an approved template.
 */

export type ParamSource = { kind: 'path'; path: string } | { kind: 'text'; text: string } | { kind: 'name' };

export interface HookMapping {
  phone?: string
  name?: string
  email?: string
  /** Added to 10-digit numbers without a country code. */
  country_code: string
  fields: { path: string; field_id: string }[]
  tag_names: string[]
  template: { id: string; name: string; language: string; params: ParamSource[] } | null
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
  }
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
export function resolveRequest(payload: unknown, mapping: HookMapping): ResolvedRequest {
  const rawPhone = getPath(payload, mapping.phone)
  const phone = normalizePhone(rawPhone, mapping.country_code)
  const name = getPath(payload, mapping.name).slice(0, 120)
  const email = getPath(payload, mapping.email).slice(0, 200)
  const fields = mapping.fields
    .map((f) => ({ field_id: f.field_id, value: getPath(payload, f.path) }))
    .filter((f) => f.value)
  const params = (mapping.template?.params ?? []).map((p) => {
    const v = p.kind === 'text' ? p.text.trim() : p.kind === 'name' ? name.split(/\s+/)[0] ?? '' : getPath(payload, p.path)
    // Meta rejects an empty variable; a dash keeps the message readable.
    return (v || '-').replace(/\s*\n\s*/g, ' ').slice(0, 1000)
  })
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
