import { describe, expect, it } from 'vitest'

import {
  AI_FEATURES,
  DEFAULT_CONTROLS,
  alertLevel,
  decide,
  effectiveMonthlyCap,
  needsTotals,
  parseControls,
  periodKey,
  roleMayUse,
  workspaceColumns,
  type AiControls,
} from './controls'

const TPC = 1000
const c = (over: Partial<AiControls> = {}): AiControls => ({ ...DEFAULT_CONTROLS, ...over })
const totals = (month = 0, mode = 0, day = 0) => ({ monthTokens: month, modeMonthTokens: mode, userDayTokens: day })

describe('parseControls', () => {
  it('defaults when there is no row', () => {
    expect(parseControls(null)).toEqual(DEFAULT_CONTROLS)
  })

  it('keeps valid values and drops bad ones', () => {
    const p = parseControls({
      feature_access: { suggest: 'admins', translate: 'off', draft: 'everyone', auto_reply: 'off', bogus: 'off' },
      monthly_cap_credits: '2000',
      feature_caps: { auto_reply: 500, help: 10, voice: 5, nope: 3, brief: -4 },
      person_daily_cap_credits: 0,
      at_cap: 'alert',
      platform_blocked: true,
      platform_cap_credits: 9000,
      platform_note: '  unpaid  ',
    })
    // 'everyone' is the default and isn't stored; auto_reply isn't a person tool.
    expect(p.featureAccess).toEqual({ suggest: 'admins', translate: 'off' })
    expect(p.monthlyCapCredits).toBe(2000)
    expect(p.featureCaps).toEqual({ auto_reply: 500 })
    expect(p.personDailyCapCredits).toBeNull()
    expect(p.atCap).toBe('alert')
    expect(p.platformBlocked).toBe(true)
    expect(p.platformCapCredits).toBe(9000)
    expect(p.platformNote).toBe('unpaid')
  })

  it('never saves platform columns from the workspace', () => {
    const cols = workspaceColumns(c({ platformBlocked: true, platformCapCredits: 5 }))
    expect(Object.keys(cols).some((k) => k.startsWith('platform'))).toBe(false)
  })
})

describe('roleMayUse', () => {
  it('everyone = agents and up; viewers only for Ask', () => {
    expect(roleMayUse(c(), 'suggest', 'agent')).toBe(true)
    expect(roleMayUse(c(), 'suggest', 'viewer')).toBe(false)
    expect(roleMayUse(c(), 'help', 'viewer')).toBe(true)
  })
  it('admins only and off', () => {
    const x = c({ featureAccess: { suggest: 'admins', translate: 'off' } })
    expect(roleMayUse(x, 'suggest', 'agent')).toBe(false)
    expect(roleMayUse(x, 'suggest', 'admin')).toBe(true)
    expect(roleMayUse(x, 'translate', 'owner')).toBe(false)
  })
})

describe('decide', () => {
  const base = { role: null, userId: null, totals: null, tokensPerCredit: TPC } as const

  it('allows by default', () => {
    for (const f of AI_FEATURES) expect(decide({ ...base, controls: c(), feature: f })).toEqual({ ok: true })
  })

  it('platform block stops everything, even Ask', () => {
    const x = c({ platformBlocked: true })
    expect(decide({ ...base, controls: x, feature: 'auto_reply' })).toEqual({ ok: false, code: 'platform_blocked' })
    expect(decide({ ...base, controls: x, feature: 'help' })).toEqual({ ok: false, code: 'platform_blocked' })
  })

  it('checks role only for tools a person uses', () => {
    const x = c({ featureAccess: { suggest: 'admins', brief: 'off' } })
    expect(decide({ ...base, controls: x, feature: 'suggest', role: 'agent', userId: 'u' })).toEqual({ ok: false, code: 'role' })
    expect(decide({ ...base, controls: x, feature: 'brief', role: 'owner', userId: 'u' })).toEqual({ ok: false, code: 'feature_off' })
    expect(decide({ ...base, controls: x, feature: 'suggest', role: 'admin', userId: 'u' })).toEqual({ ok: true })
  })

  it('monthly, per-tool and per-person limits when set to stop', () => {
    const x = c({ monthlyCapCredits: 100, featureCaps: { auto_reply: 20 }, personDailyCapCredits: 5 })
    expect(decide({ ...base, controls: x, feature: 'insight', totals: totals(100_000) })).toEqual({ ok: false, code: 'workspace_cap' })
    expect(decide({ ...base, controls: x, feature: 'auto_reply', totals: totals(50_000, 20_000) })).toEqual({ ok: false, code: 'feature_cap' })
    expect(decide({ ...base, controls: x, feature: 'insight', totals: totals(50_000, 20_000) })).toEqual({ ok: true })
    expect(
      decide({ ...base, controls: x, feature: 'suggest', role: 'agent', userId: 'u', totals: totals(10_000, 0, 5_000) }),
    ).toEqual({ ok: false, code: 'person_cap' })
    // Automatic uses have no person limit.
    expect(decide({ ...base, controls: x, feature: 'auto_reply', totals: totals(10_000, 0, 5_000) })).toEqual({ ok: true })
  })

  it('alert-only limits never stop, but the platform limit always does', () => {
    const x = c({ atCap: 'alert', monthlyCapCredits: 10, platformCapCredits: 50 })
    expect(decide({ ...base, controls: x, feature: 'auto_reply', totals: totals(20_000) })).toEqual({ ok: true })
    expect(decide({ ...base, controls: x, feature: 'auto_reply', totals: totals(50_000) })).toEqual({ ok: false, code: 'platform_cap' })
  })

  it('Ask and voice never count against limits', () => {
    const x = c({ monthlyCapCredits: 1, platformCapCredits: 1 })
    expect(decide({ ...base, controls: x, feature: 'help', role: 'viewer', userId: 'u', totals: totals(9e9) })).toEqual({ ok: true })
    expect(needsTotals(x, 'help')).toBe(false)
    expect(needsTotals(x, 'voice')).toBe(false)
    // An admin can always test the AI connection, even at a limit.
    expect(needsTotals(x, 'setup_check')).toBe(false)
    expect(decide({ ...base, controls: x, feature: 'setup_check', totals: totals(9e9) })).toEqual({ ok: true })
  })
})

describe('needsTotals', () => {
  it('only reads usage when a limit applies', () => {
    expect(needsTotals(c(), 'auto_reply')).toBe(false)
    expect(needsTotals(c({ monthlyCapCredits: 5 }), 'auto_reply')).toBe(true)
    expect(needsTotals(c({ monthlyCapCredits: 5, atCap: 'alert' }), 'auto_reply')).toBe(false)
    expect(needsTotals(c({ platformCapCredits: 5, atCap: 'alert' }), 'auto_reply')).toBe(true)
    expect(needsTotals(c({ personDailyCapCredits: 5 }), 'auto_reply')).toBe(false)
    expect(needsTotals(c({ personDailyCapCredits: 5 }), 'suggest')).toBe(true)
  })
})

describe('alerts', () => {
  it('80% and 100% of the tightest limit', () => {
    expect(effectiveMonthlyCap(c())).toBeNull()
    expect(effectiveMonthlyCap(c({ monthlyCapCredits: 300, platformCapCredits: 200 }))).toBe(200)
    expect(alertLevel(79_999, 100, TPC)).toBe(0)
    expect(alertLevel(80_000, 100, TPC)).toBe(80)
    expect(alertLevel(100_000, 100, TPC)).toBe(100)
    expect(alertLevel(5, null, TPC)).toBe(0)
  })
  it('period key in the workspace time zone', () => {
    // 31 Jan 20:00 UTC is already 1 Feb in India.
    expect(periodKey(new Date('2027-01-31T20:00:00Z'), 'Asia/Kolkata')).toBe('2027-02')
    expect(periodKey(new Date('2027-01-31T20:00:00Z'), 'Not/AZone')).toBe('2027-01')
  })
})
