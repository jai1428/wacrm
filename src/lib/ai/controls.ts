// AI usage controls (roadmap #80): which AI tools each role may use, and
// monthly / daily limits set by the workspace's owners and admins, plus
// limits the platform admin can set. Pure rules only; the server side is
// in controls-server.ts.

import { hasMinRole, type AccountRole } from '@/lib/auth/roles'
import { BRAND } from '@/lib/brand'

/** Every kind of AI use that is logged (ai_usage_log.mode). */
export const AI_FEATURES = [
  'auto_reply',
  'suggest',
  'brief',
  'draft',
  'translate',
  'playground',
  'insight',
  'follow_up',
  'intent',
  'web_chat',
  'knowledge',
  'voice',
  'help',
  'setup_check',
  'advisor',
] as const
export type AiFeature = (typeof AI_FEATURES)[number]

/** Tools a person uses themselves; their access can be set per role. */
export const PERSON_FEATURES = ['suggest', 'brief', 'draft', 'translate', 'playground', 'help'] as const
export type PersonFeature = (typeof PERSON_FEATURES)[number]

// Never limited: Ask (free), voice (own key, no tokens here) and the
// connection test an admin needs to set AI up.
const UNLIMITED: readonly AiFeature[] = ['help', 'voice', 'setup_check']

/** Features that can have their own monthly limit. */
export const CAPPABLE_FEATURES = AI_FEATURES.filter((f) => !UNLIMITED.includes(f))

export type FeatureAccess = 'everyone' | 'admins' | 'off'
export type AtCap = 'stop' | 'alert'

export interface AiControls {
  featureAccess: Partial<Record<PersonFeature, FeatureAccess>>
  monthlyCapCredits: number | null
  featureCaps: Partial<Record<AiFeature, number>>
  personDailyCapCredits: number | null
  atCap: AtCap
  timeZone: string
  platformBlocked: boolean
  platformCapCredits: number | null
  platformNote: string | null
  /** Platform admin allows this workspace to use its own AI keys (off by default). */
  ownKeysAllowed: boolean
}

export const DEFAULT_CONTROLS: AiControls = {
  featureAccess: {},
  monthlyCapCredits: null,
  featureCaps: {},
  personDailyCapCredits: null,
  atCap: 'stop',
  timeZone: 'Asia/Kolkata',
  platformBlocked: false,
  platformCapCredits: null,
  platformNote: null,
  ownKeysAllowed: false,
}

export function isAiFeature(v: unknown): v is AiFeature {
  return typeof v === 'string' && (AI_FEATURES as readonly string[]).includes(v)
}

export function isPersonFeature(v: unknown): v is PersonFeature {
  return typeof v === 'string' && (PERSON_FEATURES as readonly string[]).includes(v)
}

function positiveInt(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 100_000_000) : null
}

function isAccess(v: unknown): v is FeatureAccess {
  return v === 'everyone' || v === 'admins' || v === 'off'
}

/** Clean a saved or submitted row into controls; unknown keys and bad values are dropped. */
export function parseControls(row: Record<string, unknown> | null | undefined): AiControls {
  if (!row) return { ...DEFAULT_CONTROLS }
  const access: AiControls['featureAccess'] = {}
  const rawAccess = (row.feature_access ?? {}) as Record<string, unknown>
  for (const f of PERSON_FEATURES) if (isAccess(rawAccess[f]) && rawAccess[f] !== 'everyone') access[f] = rawAccess[f] as FeatureAccess
  const caps: AiControls['featureCaps'] = {}
  const rawCaps = (row.feature_caps ?? {}) as Record<string, unknown>
  for (const f of CAPPABLE_FEATURES) {
    const n = positiveInt(rawCaps[f])
    if (n) caps[f] = n
  }
  return {
    featureAccess: access,
    monthlyCapCredits: positiveInt(row.monthly_cap_credits),
    featureCaps: caps,
    personDailyCapCredits: positiveInt(row.person_daily_cap_credits),
    atCap: row.at_cap === 'alert' ? 'alert' : 'stop',
    timeZone: typeof row.time_zone === 'string' && row.time_zone ? row.time_zone : DEFAULT_CONTROLS.timeZone,
    platformBlocked: row.platform_blocked === true,
    platformCapCredits: positiveInt(row.platform_cap_credits),
    platformNote: typeof row.platform_note === 'string' && row.platform_note.trim() ? row.platform_note.trim() : null,
    ownKeysAllowed: row.own_keys_allowed === true,
  }
}

/** The workspace columns to save (never the platform ones). */
export function workspaceColumns(c: AiControls) {
  return {
    feature_access: c.featureAccess,
    monthly_cap_credits: c.monthlyCapCredits,
    feature_caps: c.featureCaps,
    person_daily_cap_credits: c.personDailyCapCredits,
    at_cap: c.atCap,
  }
}

export function accessFor(c: AiControls, feature: PersonFeature): FeatureAccess {
  return c.featureAccess[feature] ?? 'everyone'
}

/** Whether a person with this role may use a tool. 'everyone' means agents and up (viewers too for Ask Metawox). */
export function roleMayUse(c: AiControls, feature: PersonFeature, role: AccountRole): boolean {
  const access = accessFor(c, feature)
  if (access === 'off') return false
  if (access === 'admins') return hasMinRole(role, 'admin')
  return feature === 'help' ? true : hasMinRole(role, 'agent')
}

/** Whether any limit needs usage totals to be read. */
export function needsTotals(c: AiControls, feature: AiFeature): boolean {
  if (UNLIMITED.includes(feature)) return false
  if (c.platformCapCredits) return true
  if (c.atCap !== 'stop') return false
  return Boolean(c.monthlyCapCredits || c.featureCaps[feature] || (c.personDailyCapCredits && isPersonFeature(feature)))
}

export interface UsageTotals {
  monthTokens: number
  modeMonthTokens: number
  userDayTokens: number
}

export type BlockCode =
  | 'platform_blocked'
  | 'platform_cap'
  | 'feature_off'
  | 'role'
  | 'workspace_cap'
  | 'feature_cap'
  | 'person_cap'

export type Decision = { ok: true } | { ok: false; code: BlockCode }

/**
 * May this AI use go ahead? `role` is the person asking (null for automatic
 * uses such as auto-reply and insights); `totals` is usage so far (null when
 * no limit needs it).
 */
export function decide(args: {
  controls: AiControls
  feature: AiFeature
  role: AccountRole | null
  userId: string | null
  totals: UsageTotals | null
  tokensPerCredit: number
}): Decision {
  const { controls: c, feature, role, totals, tokensPerCredit: tpc } = args
  if (c.platformBlocked) return { ok: false, code: 'platform_blocked' }
  if (role && isPersonFeature(feature)) {
    if (accessFor(c, feature) === 'off') return { ok: false, code: 'feature_off' }
    if (!roleMayUse(c, feature, role)) return { ok: false, code: 'role' }
  }
  if (!totals || UNLIMITED.includes(feature)) return { ok: true }
  if (c.platformCapCredits && totals.monthTokens >= c.platformCapCredits * tpc) return { ok: false, code: 'platform_cap' }
  if (c.atCap !== 'stop') return { ok: true }
  if (c.monthlyCapCredits && totals.monthTokens >= c.monthlyCapCredits * tpc) return { ok: false, code: 'workspace_cap' }
  const featureCap = c.featureCaps[feature]
  if (featureCap && totals.modeMonthTokens >= featureCap * tpc) return { ok: false, code: 'feature_cap' }
  if (c.personDailyCapCredits && args.userId && isPersonFeature(feature) && totals.userDayTokens >= c.personDailyCapCredits * tpc) {
    return { ok: false, code: 'person_cap' }
  }
  return { ok: true }
}

/** Message shown to the person when a use is blocked. */
export const BLOCK_MESSAGES: Record<BlockCode, string> = {
  platform_blocked: 'AI is turned off for this workspace by the platform. Contact support.',
  platform_cap: "This workspace has reached this month's AI limit set by the platform. Contact support.",
  feature_off: 'Your workspace admin has turned this AI tool off.',
  role: 'Your workspace admin has allowed this AI tool for admins only.',
  workspace_cap: "This workspace has reached its monthly AI limit. An owner or admin can raise it in AI agents → Usage & limits.",
  feature_cap: "This AI tool has reached its monthly limit. An owner or admin can raise it in AI agents → Usage & limits.",
  person_cap: "You have reached today's AI limit per person. It resets tomorrow.",
}

/** The tightest monthly limit that applies to the whole workspace, in credits. */
export function effectiveMonthlyCap(c: AiControls): number | null {
  const caps = [c.platformCapCredits, c.monthlyCapCredits].filter((n): n is number => typeof n === 'number')
  return caps.length ? Math.min(...caps) : null
}

/** 0, 80 or 100: how far this month's use is through the monthly limit. */
export function alertLevel(monthTokens: number, capCredits: number | null, tokensPerCredit: number): 0 | 80 | 100 {
  if (!capCredits) return 0
  const cap = capCredits * tokensPerCredit
  if (monthTokens >= cap) return 100
  if (monthTokens * 100 >= cap * 80) return 80
  return 0
}

/** 'YYYY-MM' for a date in a time zone. */
export function periodKey(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(date)
    const y = parts.find((p) => p.type === 'year')?.value
    const m = parts.find((p) => p.type === 'month')?.value
    if (y && m) return `${y}-${m}`
  } catch {
    // Unknown time zone: fall through to UTC.
  }
  return date.toISOString().slice(0, 7)
}

/** Shown when a workspace tries to use its own AI key without the platform's permission. */
export const OWN_KEYS_OFF_MESSAGE =
  `Using your own AI account is not enabled for this workspace. Use ${BRAND.name} AI, or contact support to turn it on.`
