import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { deliverPush } from '@/lib/push/server'

export const maxDuration = 20

/**
 * POST /api/push/deliver { kind, id } — called by the database (migration
 * 096) when a notification or an assigned customer message is saved.
 */
export async function POST(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = (await request.json().catch(() => ({}))) as { kind?: unknown; id?: unknown }
  const kind = b.kind === 'notification' || b.kind === 'message' ? b.kind : null
  const id = typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : null
  if (!kind || !id) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  try {
    const sent = await deliverPush(db, kind, id)
    return NextResponse.json({ sent })
  } catch (err) {
    console.error('[push] deliver failed:', err)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
