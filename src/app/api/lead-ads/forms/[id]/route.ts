// PUT /api/lead-ads/forms/:id — a lead form's settings (roadmap #72), admins.
//   { enabled?, tagNames?, fieldMap?, template? }

import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { asFormSettings } from '@/lib/lead-ads/leads'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>

    const db = supabaseAdmin()
    const { data: form } = await db.from('lead_ad_forms').select('id, name, form_id').eq('account_id', ctx.accountId).eq('id', id).maybeSingle()
    if (!form) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    const s = asFormSettings({
      enabled: body.enabled,
      tag_names: Array.isArray(body.tagNames) ? (body.tagNames as unknown[]).map((t) => (typeof t === 'string' ? t.trim().slice(0, 50) : '')) : [],
      field_map: body.fieldMap,
      template: body.template,
    })
    // Mapped fields must be this workspace's contact fields.
    const fieldIds = [...new Set(Object.values(s.fieldMap))]
    if (fieldIds.length) {
      const { data: defs } = await db.from('custom_fields').select('id').eq('account_id', ctx.accountId).eq('entity', 'contact').in('id', fieldIds)
      const ok = new Set((defs ?? []).map((d) => d.id as string))
      for (const [k, v] of Object.entries(s.fieldMap)) if (!ok.has(v)) delete s.fieldMap[k]
    }
    if (s.template) {
      const { data: tpl } = await db
        .from('message_templates')
        .select('id')
        .eq('account_id', ctx.accountId)
        .eq('name', s.template.name)
        .eq('status', 'Approved')
        .limit(1)
      if (!tpl?.length) return NextResponse.json({ error: 'template_not_approved' }, { status: 400 })
    }

    const { error } = await db
      .from('lead_ad_forms')
      .update({
        enabled: 'enabled' in body ? body.enabled === true : undefined,
        tag_names: s.tagNames,
        field_map: s.fieldMap,
        template: s.template,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })

    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: 'form_updated',
      entity_type: 'lead_ads',
      entity_label: (form.name as string | null) ?? (form.form_id as string),
      details: { enabled: 'enabled' in body ? body.enabled === true : null, greeting: Boolean(s.template) },
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
