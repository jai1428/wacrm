// /api/calls/settings — WhatsApp Calling settings on the business number
// (roadmap #33). Stored by Meta, not Metawox. Admins and owners.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import {
  WEEK,
  explainCallError,
  getCallingSettings,
  loadWaConnection,
  saveCallingSettings,
  type CallingSettings,
} from '@/lib/calls/meta'

export const dynamic = 'force-dynamic'

function parse(body: unknown): CallingSettings | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const hours = (b.hours && typeof b.hours === 'object' ? b.hours : {}) as Record<string, unknown>
  const days = Array.isArray(hours.days) ? hours.days : []
  return {
    enabled: b.enabled === true,
    showCallButton: b.showCallButton !== false,
    askAfterCalls: b.askAfterCalls === true,
    hours: {
      enabled: hours.enabled === true,
      timezone: typeof hours.timezone === 'string' && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(hours.timezone) ? hours.timezone : 'Asia/Kolkata',
      days: days
        .filter((d): d is Record<string, unknown> => !!d && typeof d === 'object')
        .map((d) => ({ day: String(d.day), open: String(d.open ?? '').replace(':', ''), close: String(d.close ?? '').replace(':', '') }))
        .filter((d) => (WEEK as readonly string[]).includes(d.day) && /^\d{4}$/.test(d.open) && /^\d{4}$/.test(d.close) && d.open < d.close)
        .slice(0, 14),
    },
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const conn = await loadWaConnection(supabaseAdmin(), ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      return NextResponse.json({ settings: await getCallingSettings(conn) })
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const settings = parse(await request.json().catch(() => null))
    if (!settings) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
    if (settings.hours.enabled && settings.hours.days.length === 0) return NextResponse.json({ error: 'no_hours' }, { status: 400 })
    const db = supabaseAdmin()
    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    const before = await getCallingSettings(conn).catch(() => null)
    try {
      await saveCallingSettings(conn, settings)
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: before && before.enabled === settings.enabled ? 'calling_changed' : settings.enabled ? 'calling_on' : 'calling_off',
      entity_type: 'whatsapp',
      entity_label: 'WhatsApp Calling',
      details: {},
    })
    return NextResponse.json({ settings: await getCallingSettings(conn).catch(() => settings) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
