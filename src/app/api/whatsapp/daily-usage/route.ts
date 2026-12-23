import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/**
 * GET /api/whatsapp/daily-usage
 *
 * How many different people this workspace has sent a template to in
 * the last 24 hours, the figure Meta's daily messaging limit counts.
 * Shown beside the limit on the broadcast screen.
 */
export async function GET() {
  try {
    const { supabase, accountId, userId } = await getCurrentAccount()

    const limit = checkRateLimit(`whatsapp-daily-usage:${userId}`, RATE_LIMITS.whatsappHealth)
    if (!limit.success) return rateLimitResponse(limit)

    const { data, error } = await supabase.rpc('template_reach_24h', { p_account_id: accountId })
    if (error) {
      console.error('[whatsapp/daily-usage] count failed:', error.message)
      return NextResponse.json({ reached24h: null }, { headers: { 'Cache-Control': 'no-store' } })
    }

    return NextResponse.json(
      { reached24h: typeof data === 'number' ? data : Number(data ?? 0) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
