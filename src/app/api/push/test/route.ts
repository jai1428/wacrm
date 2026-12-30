import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { pushToUser } from '@/lib/push/server'
import { checkRateLimit } from '@/lib/rate-limit'
import { BRAND } from '@/lib/brand'

/** POST /api/push/test: a test notification to all of the caller's devices. */
export async function POST() {
  try {
    const { userId } = await getCurrentAccount()
    if (!checkRateLimit(`push-test:${userId}`, { limit: 5, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'Wait a minute before sending another test.' }, { status: 429 })
    }
    const sent = await pushToUser(supabaseAdmin(), userId, {
      title: BRAND.name,
      body: 'Notifications are working on this device.',
      url: '/notifications',
      tag: 'test',
    })
    if (!sent) return NextResponse.json({ error: 'No device received it. Turn on notifications on this device first.' }, { status: 404 })
    return NextResponse.json({ ok: true, sent })
  } catch (err) {
    return toErrorResponse(err)
  }
}
