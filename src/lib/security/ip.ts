/**
 * Allowed-IP rules for a workspace (roadmap #38).
 *
 * A rule is one address ("203.0.113.7", "2001:db8::1") or a range in
 * CIDR form ("203.0.113.0/24", "2001:db8::/32"). Pure TypeScript so it
 * runs in middleware (edge) and in Node routes alike.
 */

export const MAX_IP_RULES = 50

type Parsed = { v: 4 | 6; bytes: number[] }

function parseV4(s: string): number[] | null {
  const parts = s.split('.')
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n > 255) return null
    out.push(n)
  }
  return out
}

function parseV6(s: string): number[] | null {
  let str = s
  // An IPv4 tail such as ::ffff:1.2.3.4
  let tail: number[] = []
  const lastColon = str.lastIndexOf(':')
  if (lastColon !== -1 && str.slice(lastColon + 1).includes('.')) {
    const v4 = parseV4(str.slice(lastColon + 1))
    if (!v4) return null
    tail = v4
    str = str.slice(0, lastColon + 1) + '0:0'
  }
  const halves = str.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const groups = halves.length === 2 ? 8 - head.length - rest.length : 0
  if (halves.length === 1 && head.length !== 8) return null
  if (groups < 0) return null
  const all = [...head, ...Array(halves.length === 2 ? groups : 0).fill('0'), ...rest]
  if (all.length !== 8) return null
  const bytes: number[] = []
  for (const g of all) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null
    const n = parseInt(g, 16)
    bytes.push(n >> 8, n & 0xff)
  }
  if (tail.length) bytes.splice(12, 4, ...tail)
  return bytes
}

export function parseIp(raw: string): Parsed | null {
  const s = raw.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (!s) return null
  if (s.includes(':')) {
    const b = parseV6(s)
    if (!b) return null
    // ::ffff:a.b.c.d is an IPv4 address in disguise
    if (b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff) {
      return { v: 4, bytes: b.slice(12) }
    }
    return { v: 6, bytes: b }
  }
  const b = parseV4(s)
  return b ? { v: 4, bytes: b } : null
}

export interface IpRule {
  v: 4 | 6
  bytes: number[]
  prefix: number
}

export function parseRule(raw: string): IpRule | null {
  const s = raw.trim()
  if (!s) return null
  const [addr, len, extra] = s.split('/')
  if (extra !== undefined) return null
  const ip = parseIp(addr)
  if (!ip) return null
  const max = ip.v === 4 ? 32 : 128
  let prefix = max
  if (len !== undefined) {
    if (!/^\d{1,3}$/.test(len)) return null
    prefix = Number(len)
    if (prefix > max) return null
    // An IPv4 range written in IPv6-mapped form keeps its IPv4 length.
    if (ip.v === 4 && addr.includes(':')) prefix = Math.max(0, prefix - 96)
  }
  return { v: ip.v, bytes: ip.bytes, prefix }
}

function inRule(ip: Parsed, rule: IpRule): boolean {
  if (ip.v !== rule.v) return false
  let bits = rule.prefix
  for (let i = 0; i < ip.bytes.length && bits > 0; i++) {
    const take = Math.min(8, bits)
    const mask = (0xff << (8 - take)) & 0xff
    if ((ip.bytes[i] & mask) !== (rule.bytes[i] & mask)) return false
    bits -= take
  }
  return true
}

/** Does `ip` match any rule? An unreadable IP matches nothing. */
export function ipAllowed(ip: string | null | undefined, rules: readonly string[]): boolean {
  if (!ip) return false
  const parsed = parseIp(ip)
  if (!parsed) return false
  for (const r of rules) {
    const rule = parseRule(r)
    if (rule && inRule(parsed, rule)) return true
  }
  return false
}

/**
 * Clean a list typed by a person: one rule per line or comma, comments
 * after '#' dropped, duplicates removed. Returns the rules and the
 * entries that are not valid addresses.
 */
export function normalizeRules(input: string | readonly string[]): { rules: string[]; invalid: string[] } {
  const items = (Array.isArray(input) ? input : String(input).split(/[\n,]+/))
    .map((s) => s.replace(/#.*$/, '').trim())
    .filter(Boolean)
  const rules: string[] = []
  const invalid: string[] = []
  for (const item of items) {
    const rule = parseRule(item)
    if (!rule) {
      invalid.push(item)
      continue
    }
    const text = item.replace(/\s+/g, '').toLowerCase()
    if (!rules.includes(text)) rules.push(text)
  }
  return { rules, invalid }
}

/** The visitor's IP as seen by Vercel / a reverse proxy. */
export function clientIpFromHeaders(headers: { get(name: string): string | null }): string | null {
  const real = headers.get('x-real-ip')?.trim()
  if (real) return real
  const fwd = headers.get('x-forwarded-for')
  if (fwd) {
    const first = fwd.split(',')[0]?.trim()
    if (first) return first
  }
  return headers.get('cf-connecting-ip')?.trim() || null
}
