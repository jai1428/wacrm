// POST /api/lead-ads/forms/:id/import — bring in a form's leads from the
// last 90 days (roadmap #72), admins. Each call works for ~45 s and says
// whether it finished; the screen calls again until it has. Imported
// leads never get the WhatsApp greeting.

import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { importForm } from '@/lib/lead-ads/sync'
import { checkRateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (!checkRateLimit(`lead-ads-import:${ctx.accountId}`, { limit: 20, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
    }
    const db = supabaseAdmin()
    const res = await importForm(db, ctx.accountId, id)
    if (!res.ok) {
      const status = res.error === 'not_found' ? 404 : res.error === 'not_connected' ? 409 : 502
      return NextResponse.json(res, { status })
    }
    if (res.done) {
      const { data: form } = await db.from('lead_ad_forms').select('name, form_id').eq('id', id).maybeSingle()
      await db.from('activity_log').insert({
        account_id: ctx.accountId,
        actor_user_id: ctx.userId,
        action: 'imported',
        entity_type: 'lead_ads',
        entity_label: (form?.name as string | null) ?? (form?.form_id as string | null) ?? null,
        details: { processed: res.processed },
      })
    }
    return NextResponse.json(res)
  } catch (err) {
    return toErrorResponse(err)
  }
}
