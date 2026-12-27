// /api/insights/social — Instagram and Facebook post insights (agents and up).
//   GET ?refresh=1  skip the 10-minute cache

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadSocialInsights } from '@/lib/insights/social'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const refresh = new URL(request.url).searchParams.get('refresh') === '1'
    return NextResponse.json(await loadSocialInsights(supabaseAdmin(), ctx.accountId, { refresh }))
  } catch (err) {
    return toErrorResponse(err)
  }
}
