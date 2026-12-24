import { MAX_IP_RULES, normalizeRules } from './ip'

/** Workspace privacy & security settings (roadmap #38). */

export const MESSAGE_RETENTION_OPTIONS = [30, 90, 180, 365, 730] as const
export const MEDIA_RETENTION_OPTIONS = [30, 90, 180, 365] as const
export const DELETION_GRACE_DAYS = 14

export interface SecuritySettings {
  require_two_step: boolean
  ip_rules_enabled: boolean
  ip_rules: string[]
  ip_rules_for_api_keys: boolean
  message_retention_days: number | null
  media_retention_days: number | null
  deletion_scheduled_for: string | null
}

export const DEFAULT_SECURITY: SecuritySettings = {
  require_two_step: false,
  ip_rules_enabled: false,
  ip_rules: [],
  ip_rules_for_api_keys: false,
  message_retention_days: null,
  media_retention_days: null,
  deletion_scheduled_for: null,
}

export type PatchError =
  | { code: 'invalid_body' }
  | { code: 'invalid_ips'; invalid: string[] }
  | { code: 'too_many_ips'; max: number }
  | { code: 'ips_needed' }
  | { code: 'bad_retention' }

export type SecurityPatch = Partial<Omit<SecuritySettings, 'deletion_scheduled_for'>>

function retention(value: unknown, allowed: readonly number[]): number | null | undefined | 'bad' {
  if (value === undefined) return undefined
  if (value === null || value === '' || value === 'off') return null
  const n = Number(value)
  return allowed.includes(n) ? n : 'bad'
}

/**
 * Check a settings change sent by the page. `current` is what is saved,
 * so turning the IP list on is refused while the list is empty.
 */
export function parseSecurityPatch(
  body: unknown,
  current: SecuritySettings,
): { ok: true; patch: SecurityPatch } | { ok: false; error: PatchError } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: { code: 'invalid_body' } }
  const b = body as Record<string, unknown>
  const patch: SecurityPatch = {}

  for (const key of ['require_two_step', 'ip_rules_enabled', 'ip_rules_for_api_keys'] as const) {
    if (b[key] === undefined) continue
    if (typeof b[key] !== 'boolean') return { ok: false, error: { code: 'invalid_body' } }
    patch[key] = b[key] as boolean
  }

  if (b.ip_rules !== undefined) {
    if (typeof b.ip_rules !== 'string' && !(Array.isArray(b.ip_rules) && b.ip_rules.every((x) => typeof x === 'string'))) {
      return { ok: false, error: { code: 'invalid_body' } }
    }
    const { rules, invalid } = normalizeRules(b.ip_rules as string | string[])
    if (invalid.length) return { ok: false, error: { code: 'invalid_ips', invalid: invalid.slice(0, 5) } }
    if (rules.length > MAX_IP_RULES) return { ok: false, error: { code: 'too_many_ips', max: MAX_IP_RULES } }
    patch.ip_rules = rules
  }

  const msg = retention(b.message_retention_days, MESSAGE_RETENTION_OPTIONS)
  const media = retention(b.media_retention_days, MEDIA_RETENTION_OPTIONS)
  if (msg === 'bad' || media === 'bad') return { ok: false, error: { code: 'bad_retention' } }
  if (msg !== undefined) patch.message_retention_days = msg
  if (media !== undefined) patch.media_retention_days = media

  const enabled = patch.ip_rules_enabled ?? current.ip_rules_enabled
  const rules = patch.ip_rules ?? current.ip_rules
  if (enabled && rules.length === 0) return { ok: false, error: { code: 'ips_needed' } }

  return { ok: true, patch }
}

/** Owner-only fields; admins may change the rest. */
export function touchesOwnerFields(patch: SecurityPatch): boolean {
  return patch.ip_rules !== undefined || patch.ip_rules_enabled !== undefined || patch.ip_rules_for_api_keys !== undefined
}
