import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { isPushEndpoint } from '@/lib/push/webpush'

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/

/**
 * POST /api/push/subscribe { endpoint, keys: { p256dh, auth }, label? }
 * Saves this device for the signed-in teammate. A device that was saved
 * by someone else (shared computer) moves to the current person.
 */
export async function POST(request: Request) {
  try {
    const { userId, accountId } = await getCurrentAccount()
    const b = (await request.json().catch(() => ({}))) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; label?: unknown }
    const endpoint = typeof b.endpoint === 'string' ? b.endpoint : ''
    const p256dh = typeof b.keys?.p256dh === 'string' ? b.keys.p256dh : ''
    const authKey = typeof b.keys?.auth === 'string' ? b.keys.auth : ''
    if (!isPushEndpoint(endpoint) || endpoint.length > 1000) return NextResponse.json({ error: 'This browser\'s push service is not supported.' }, { status: 400 })
    if (!B64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 100 || !B64URL.test(authKey) || authKey.length < 16 || authKey.length > 40) {
      return NextResponse.json({ error: 'The browser sent an invalid subscription.' }, { status: 400 })
    }
    const label = typeof b.label === 'string' ? b.label.trim().slice(0, 80) || null : null
    const { error } = await supabaseAdmin()
      .from('push_subscriptions')
      .upsert(
        { endpoint, user_id: userId, account_id: accountId, p256dh, auth_key: authKey, device_label: label, failure_count: 0 },
        { onConflict: 'endpoint' },
      )
    if (error) return NextResponse.json({ error: 'Could not save this device.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/push/subscribe { endpoint }: stop pushes to this device. */
export async function DELETE(request: Request) {
  try {
    const { userId } = await getCurrentAccount()
    const b = (await request.json().catch(() => ({}))) as { endpoint?: unknown }
    if (typeof b.endpoint !== 'string') return NextResponse.json({ error: 'Missing device.' }, { status: 400 })
    await supabaseAdmin().from('push_subscriptions').delete().eq('endpoint', b.endpoint).eq('user_id', userId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
