import { ipAllowed } from './ip'

/**
 * Decides whether a signed-in person may use the app right now
 * (roadmap #38). Pure, so middleware and tests share it.
 *
 *   blocked → their IP is not on the workspace's allowed list
 *   verify  → they have 2-step on but have not entered a code this session
 *   setup   → the workspace requires 2-step and they have not set it up
 */

export interface SecurityPolicy {
  account_id: string | null
  role: string | null
  require_two_step: boolean
  ip_rules: string[] | null
  deletion_scheduled_for: string | null
}

export interface AssuranceLevels {
  currentLevel: string | null
  nextLevel: string | null
}

export type GateDecision = 'ok' | 'blocked' | 'verify' | 'setup'

export function decideGate(input: {
  aal: AssuranceLevels | null
  policy: SecurityPolicy | null
  ip: string | null
}): GateDecision {
  const { aal, policy, ip } = input
  if (policy?.ip_rules && policy.ip_rules.length > 0 && !ipAllowed(ip, policy.ip_rules)) return 'blocked'
  const hasTwoStep = aal?.nextLevel === 'aal2'
  if (hasTwoStep && aal?.currentLevel !== 'aal2') return 'verify'
  if (policy?.require_two_step && !hasTwoStep) return 'setup'
  return 'ok'
}

export const GATE_PATHS: Record<Exclude<GateDecision, 'ok'>, string> = {
  blocked: '/blocked',
  verify: '/verify-login',
  setup: '/setup-two-step',
}

/** API paths a signed-in browser may call even when gated, or that have their own auth. */
export function isUngatedApi(pathname: string): boolean {
  return (
    pathname.startsWith('/api/v1/') ||
    pathname.includes('/webhook') ||
    /\/cron\/?$/.test(pathname) ||
    pathname.startsWith('/api/webchat') ||
    pathname.startsWith('/api/privacy/cron')
  )
}

export function parsePolicy(raw: unknown): SecurityPolicy | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  return {
    account_id: typeof r.account_id === 'string' ? r.account_id : null,
    role: typeof r.role === 'string' ? r.role : null,
    require_two_step: r.require_two_step === true,
    ip_rules: Array.isArray(r.ip_rules) ? r.ip_rules.filter((x): x is string => typeof x === 'string') : null,
    deletion_scheduled_for: typeof r.deletion_scheduled_for === 'string' ? r.deletion_scheduled_for : null,
  }
}
