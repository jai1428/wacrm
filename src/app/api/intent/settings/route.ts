// /api/intent/settings — the WhatsApp number and first message used for
// {whatsapp_link} in comment replies (Intent Capture, roadmap #60).
//   GET  { phone, message, defaultMessage, enabled, canEdit }  (agents and up;
//        the connected number is filled in the first time)
//   PUT  { phone, message }                                     (admins and owners)

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { DEFAULT_WA_MESSAGE } from '@/lib/intent/intent'
import { loadIntentSettings, resolveWaPhone } from '@/lib/intent/server'
import { isValidWaPhone, phoneDigits } from '@/lib/wa-links'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const ctx = await requireRole('agent')
    const db = supabaseAdmin()
    const settings = await loadIntentSettings(db, ctx.accountId)
    const phone = await resolveWaPhone(db, ctx.accountId, settings)
    return NextResponse.json({
      phone,
      message: settings.message,
      defaultMessage: DEFAULT_WA_MESSAGE,
      enabled: settings.enabled,
      canEdit: ctx.role === 'owner' || ctx.role === 'admin',
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { phone?: unknown; message?: unknown }
    const phone = phoneDigits(typeof body.phone === 'string' ? body.phone : '')
    if (phone && !isValidWaPhone(phone)) return NextResponse.json({ error: 'bad_phone' }, { status: 400 })
    const message = typeof body.message === 'string' ? body.message.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    const { error } = await supabaseAdmin()
      .from('ai_features')
      .upsert(
        { account_id: ctx.accountId, intent_wa_phone: phone || null, intent_wa_message: message || null, updated_at: new Date().toISOString() },
        { onConflict: 'account_id' }
      )
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    return NextResponse.json({ ok: true, phone: phone || null, message: message || null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
