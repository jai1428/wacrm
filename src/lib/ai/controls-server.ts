// AI usage controls, server side (roadmap #80): check a use against the
// workspace's and the platform's controls before calling the AI, and record
// every use (ok, failed or blocked) in ai_usage_log, charging the AI wallet
// for Metawox AI and alerting owners and admins near a monthly limit.

import type { SupabaseClient } from '@supabase/supabase-js'

import type { AccountRole } from '@/lib/auth/roles'
import { chargeAiTokens, estimateTokens, loadWalletSettings } from '@/lib/wallets/server'
import {
  BLOCK_MESSAGES,
  alertLevel,
  decide,
  effectiveMonthlyCap,
  needsTotals,
  parseControls,
  periodKey,
  type AiControls,
  type AiFeature,
  type BlockCode,
  type UsageTotals,
} from './controls'
import { generateReply, type GenerateArgs } from './generate'
import { logAiUsage } from './usage'
import type { AiConfig, AiUsage, GenerateResult } from './types'

const CACHE_MS = 20_000
const cache = new Map<string, { at: number; controls: AiControls }>()

export async function loadControls(db: SupabaseClient, accountId: string, fresh = false): Promise<AiControls> {
  const hit = cache.get(accountId)
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.controls
  const { data } = await db.from('ai_controls').select('*').eq('account_id', accountId).maybeSingle()
  const controls = parseControls(data as Record<string, unknown> | null)
  cache.set(accountId, { at: Date.now(), controls })
  return controls
}

/** Drop the cached controls after a change. */
export function forgetControls(accountId: string) {
  cache.delete(accountId)
}

export async function usageTotals(
  db: SupabaseClient,
  accountId: string,
  feature: AiFeature,
  userId: string | null,
  timeZone: string,
): Promise<UsageTotals> {
  const { data, error } = await db.rpc('ai_usage_totals', {
    p_account_id: accountId,
    p_mode: feature,
    p_user_id: userId,
    p_time_zone: timeZone,
  })
  if (error) throw error
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  return {
    monthTokens: Number(row?.month_tokens ?? 0),
    modeMonthTokens: Number(row?.mode_month_tokens ?? 0),
    userDayTokens: Number(row?.user_day_tokens ?? 0),
  }
}

export interface UseContext {
  accountId: string
  feature: AiFeature
  /** The person asking; omit for automatic uses. */
  userId?: string | null
  role?: AccountRole | null
  conversationId?: string | null
  channel?: string | null
}

// Automatic uses (insights every few minutes, say) that keep hitting the
// same block are logged at most once an hour per workspace and tool.
const BLOCK_LOG_MS = 60 * 60_000
const blockLogged = new Map<string, number>()
function recentlyLoggedBlock(key: string): boolean {
  const at = blockLogged.get(key)
  if (at && Date.now() - at < BLOCK_LOG_MS) return true
  blockLogged.set(key, Date.now())
  return false
}

export type CheckResult = { ok: true } | { ok: false; code: BlockCode; message: string }

/**
 * Whether this AI use may go ahead. A blocked use is logged. If the
 * controls can't be read, the use goes ahead (a database hiccup must not
 * stop replies) — limits are re-checked on the next use.
 */
export async function checkAiUse(db: SupabaseClient, ctx: UseContext): Promise<CheckResult> {
  let decision
  try {
    const controls = await loadControls(db, ctx.accountId)
    let totals: UsageTotals | null = null
    let tokensPerCredit = 1000
    if (needsTotals(controls, ctx.feature)) {
      const [t, settings] = await Promise.all([
        usageTotals(db, ctx.accountId, ctx.feature, ctx.userId ?? null, controls.timeZone),
        loadWalletSettings(db),
      ])
      totals = t
      tokensPerCredit = settings.tokensPerCredit
    }
    decision = decide({
      controls,
      feature: ctx.feature,
      role: ctx.role ?? null,
      userId: ctx.userId ?? null,
      totals,
      tokensPerCredit,
    })
  } catch (err) {
    console.error('[ai controls] check skipped:', err)
    return { ok: true }
  }
  if (decision.ok) return { ok: true }
  if (!ctx.userId && recentlyLoggedBlock(`${ctx.accountId}:${ctx.feature}:${decision.code}`)) {
    return { ok: false, code: decision.code, message: BLOCK_MESSAGES[decision.code] }
  }
  await logAiUsage(db, {
    accountId: ctx.accountId,
    conversationId: ctx.conversationId ?? null,
    mode: ctx.feature,
    provider: null,
    model: null,
    usage: null,
    userId: ctx.userId ?? null,
    channel: ctx.channel ?? null,
    status: 'blocked',
    error: decision.code,
  })
  return { ok: false, code: decision.code, message: BLOCK_MESSAGES[decision.code] }
}

export interface RecordArgs extends UseContext {
  config: Pick<AiConfig, 'provider' | 'model' | 'billing'>
  usage: AiUsage | null
  /** Text used to estimate tokens when the provider reported none. */
  fallbackText: string
  details?: Record<string, unknown>
}

/**
 * Record one successful AI use: charge the AI wallet for Metawox AI and
 * write the log row (with the tokens charged). Never throws.
 */
export async function recordAiUse(db: SupabaseClient, args: RecordArgs): Promise<void> {
  const metawox = args.config.billing === 'metawox'
  const estimated = args.usage ? 0 : estimateTokens(args.fallbackText)
  const tokens = args.usage?.totalTokens || (args.usage ? args.usage.promptTokens + args.usage.completionTokens : 0) || estimated
  try {
    await Promise.all([
      metawox
        ? chargeAiTokens(db, {
            accountId: args.accountId,
            usage: args.usage,
            fallbackText: args.fallbackText,
            mode: args.feature,
            model: args.config.model,
            conversationId: args.conversationId ?? null,
            actorUserId: args.userId ?? null,
          })
        : Promise.resolve(),
      logAiUsage(db, {
        accountId: args.accountId,
        conversationId: args.conversationId ?? null,
        mode: args.feature,
        provider: args.config.provider,
        model: args.config.model,
        usage: args.usage,
        estimatedTokens: estimated,
        billedToWallet: metawox,
        walletTokens: metawox ? tokens : 0,
        userId: args.userId ?? null,
        channel: args.channel ?? null,
        details: args.details,
      }),
    ])
  } catch (err) {
    console.error('[ai controls] record failed:', err)
  }
  void maybeAlert(db, args.accountId).catch((err) => console.error('[ai controls] alert failed:', err))
}

/** Record an AI use that failed (the provider errored). Never throws. */
export async function recordAiFailure(
  db: SupabaseClient,
  args: UseContext & { config: Pick<AiConfig, 'provider' | 'model'> | null; error: unknown },
): Promise<void> {
  const message = args.error instanceof Error ? args.error.message : String(args.error ?? 'Unknown error')
  await logAiUsage(db, {
    accountId: args.accountId,
    conversationId: args.conversationId ?? null,
    mode: args.feature,
    provider: args.config?.provider ?? null,
    model: args.config?.model ?? null,
    usage: null,
    userId: args.userId ?? null,
    channel: args.channel ?? null,
    status: 'failed',
    error: message,
  })
}

/**
 * Call the AI and record the use either way: success is logged and charged,
 * a provider error is logged as failed and thrown on.
 */
export async function generateAndRecord(
  db: SupabaseClient,
  ctx: UseContext & {
    details?: Record<string, unknown>
    /** Extra details from the answer (e.g. what a follow-up decided), never its text. */
    outcome?: (result: GenerateResult) => Record<string, unknown>
  },
  gen: GenerateArgs,
): Promise<GenerateResult> {
  let result: GenerateResult
  try {
    result = await generateReply(gen)
  } catch (err) {
    await recordAiFailure(db, { ...ctx, config: gen.config, error: err })
    throw err
  }
  let outcome: Record<string, unknown> = {}
  try {
    outcome = ctx.outcome?.(result) ?? {}
  } catch {
    // An outcome helper must never lose the log row.
  }
  await recordAiUse(db, {
    ...ctx,
    details: { ...(ctx.details ?? {}), ...outcome },
    config: gen.config,
    usage: result.usage,
    fallbackText: gen.systemPrompt + gen.messages.map((m) => m.content).join('\n') + result.text,
  })
  return result
}

/** Notify owners and admins once at 80% and once at 100% of the monthly limit. */
async function maybeAlert(db: SupabaseClient, accountId: string): Promise<void> {
  const controls = await loadControls(db, accountId)
  const cap = effectiveMonthlyCap(controls)
  if (!cap) return
  const [{ data: row }, totals, settings] = await Promise.all([
    db.from('ai_controls').select('alert_period, alert_level').eq('account_id', accountId).maybeSingle(),
    usageTotals(db, accountId, 'auto_reply', null, controls.timeZone),
    loadWalletSettings(db),
  ])
  const level = alertLevel(totals.monthTokens, cap, settings.tokensPerCredit)
  if (level === 0) return
  const period = periodKey(new Date(), controls.timeZone)
  const sent = row?.alert_period === period ? Number(row?.alert_level ?? 0) : 0
  if (sent >= level) return
  // Claim the alert so two uses at once don't both send it.
  let claim = db.from('ai_controls').update({ alert_period: period, alert_level: level }).eq('account_id', accountId)
  claim = row?.alert_period === period ? claim.eq('alert_level', sent) : row?.alert_period ? claim.eq('alert_period', row.alert_period) : claim.is('alert_period', null)
  const { data: claimed } = await claim.select('account_id')
  if (!claimed || claimed.length === 0) return

  const { data: admins } = await db.from('profiles').select('user_id').eq('account_id', accountId).in('account_role', ['owner', 'admin'])
  const stopping = level === 100 && (controls.atCap === 'stop' || controls.platformCapCredits === cap)
  const rows = ((admins ?? []) as { user_id: string }[]).map((a) => ({
    account_id: accountId,
    user_id: a.user_id,
    type: 'ai_limit',
    title: level === 100 ? "Monthly AI limit reached" : '80% of the monthly AI limit used',
    body:
      level === 100
        ? stopping
          ? `AI has used all ${cap.toLocaleString('en-IN')} credits allowed this month and is paused until next month. Raise the limit in AI agents → Usage & limits.`
          : `AI has used all ${cap.toLocaleString('en-IN')} credits set as this month's limit. It keeps running because the limit is set to alert only.`
        : `AI has used 80% of the ${cap.toLocaleString('en-IN')} credits allowed this month. See AI agents → Usage & limits.`,
  }))
  if (rows.length) await db.from('notifications').insert(rows)
}
