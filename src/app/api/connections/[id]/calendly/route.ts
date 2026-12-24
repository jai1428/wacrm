import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { asMapping, CALENDLY_PRESET } from '@/lib/integrations/inbound'

const CALENDLY = 'https://api.calendly.com'

async function calendly(path: string, auth: string, body?: unknown) {
  const res = await fetch(`${CALENDLY}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
  return { status: res.status, ok: res.ok, json }
}

function calendlyError(json: Record<string, unknown> | null, status: number): string {
  const msg = (json?.message as string | undefined) || (json?.title as string | undefined)
  if (status === 401) return 'Calendly did not accept that access token. Create a new one and try again.'
  if (status === 403) return 'Calendly webhooks need a paid Calendly plan (Standard or above).'
  return (msg || `Calendly returned ${status}`).slice(0, 300)
}

/**
 * POST /api/connections/:id/calendly { access } (admin)
 *
 * Registers this webhook with the customer's Calendly account for new and
 * cancelled bookings, and fills in the Calendly field settings if none are
 * set yet. The access token is used for this request only and never kept.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const { accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { access?: unknown }
    const auth = typeof body.access === 'string' ? body.access.trim() : ''
    if (auth.length < 20) return NextResponse.json({ error: 'Paste your Calendly personal access token.' }, { status: 400 })

    const db = supabaseAdmin()
    const { data: hook } = await db.from('inbound_hooks').select('id, path_id, mapping').eq('id', id).eq('account_id', accountId).maybeSingle()
    if (!hook) return NextResponse.json({ error: 'Webhook not found.' }, { status: 404 })
    const url = `${new URL(request.url).origin}/api/hooks/${hook.path_id}`

    const me = await calendly('/users/me', auth)
    if (!me.ok) return NextResponse.json({ error: calendlyError(me.json, me.status) }, { status: 502 })
    const resource = (me.json?.resource ?? {}) as { uri?: string; current_organization?: string }
    if (!resource.uri || !resource.current_organization) {
      return NextResponse.json({ error: 'Calendly did not return your account details.' }, { status: 502 })
    }

    const sub = await calendly('/webhook_subscriptions', auth, {
      url,
      events: ['invitee.created', 'invitee.canceled'],
      organization: resource.current_organization,
      user: resource.uri,
      scope: 'user',
    })
    // 409: this URL is already subscribed, which is what we want.
    if (!sub.ok && sub.status !== 409) return NextResponse.json({ error: calendlyError(sub.json, sub.status) }, { status: 502 })

    const mapping = asMapping(hook.mapping)
    if (!mapping.phone) {
      const next = {
        ...mapping,
        phone: CALENDLY_PRESET.phone,
        name: CALENDLY_PRESET.name,
        email: CALENDLY_PRESET.email,
        booking: { ...CALENDLY_PRESET.booking, reminders: mapping.booking?.reminders ?? [] },
      }
      await db.from('inbound_hooks').update({ mapping: next }).eq('id', hook.id)
    }
    return NextResponse.json({ ok: true, alreadyConnected: sub.status === 409 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
