// /api/account/security — workspace privacy & security settings (roadmap #38)
//
//   GET   — settings, the caller's IP and role.            Admin+.
//   PATCH — change settings. IP rules are owner-only (also
//           enforced by a database trigger).               Admin+.
//
// Errors are codes ({ error: 'invalid_ips', invalid: [...] }); the page
// shows them in the person's language.

import { NextResponse } from 'next/server'
import { headers } from 'next/headers'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { clientIpFromHeaders } from '@/lib/security/ip'
import { DEFAULT_SECURITY, parseSecurityPatch, touchesOwnerFields, type SecuritySettings } from '@/lib/security/settings'

const COLUMNS =
  'require_two_step, ip_rules_enabled, ip_rules, ip_rules_for_api_keys, message_retention_days, media_retention_days, deletion_scheduled_for'

async function load(ctx: Awaited<ReturnType<typeof requireRole>>): Promise<SecuritySettings> {
  const { data } = await ctx.supabase.from('account_security').select(COLUMNS).eq('account_id', ctx.accountId).maybeSingle()
  return { ...DEFAULT_SECURITY, ...(data ?? {}) } as SecuritySettings
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const settings = await load(ctx)
    return NextResponse.json({ settings, role: ctx.role, ip: clientIpFromHeaders(await headers()) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const limit = checkRateLimit(`admin:security:${ctx.userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const current = await load(ctx)
    const body = await request.json().catch(() => null)
    const parsed = parseSecurityPatch(body, current)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error.code, ...parsed.error }, { status: 400 })
    const patch = parsed.patch

    if (touchesOwnerFields(patch) && ctx.role !== 'owner') {
      return NextResponse.json({ error: 'owner_only' }, { status: 403 })
    }
    // Requiring 2-step: the person turning it on must already use it,
    // so they can't lock themselves out of this page.
    if (patch.require_two_step === true && !current.require_two_step) {
      const { data: aal } = await ctx.supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.currentLevel !== 'aal2') {
        return NextResponse.json({ error: 'two_step_first' }, { status: 400 })
      }
    }
    if (Object.keys(patch).length === 0) return NextResponse.json({ settings: current })

    const { error } = await ctx.supabase
      .from('account_security')
      .upsert({ account_id: ctx.accountId, ...patch }, { onConflict: 'account_id' })
    if (error) {
      console.error('[security] save failed', error)
      return NextResponse.json({ error: error.code === '42501' ? 'owner_only' : 'save_failed' }, { status: 400 })
    }
    return NextResponse.json({ settings: await load(ctx) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
