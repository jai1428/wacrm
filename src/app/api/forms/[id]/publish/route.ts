import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { buildFlowJson, validateForm } from '@/lib/forms/form-def'
import { loadForm } from '@/lib/forms/load'
import { deprecateFlow, publishFlow } from '@/lib/forms/meta'
import { loadWabaCredentials } from '@/lib/whatsapp/template-route-helpers'

export const maxDuration = 30

/**
 * POST /api/forms/:id/publish (admin) → { status, metaFlowId }
 *
 * Publishes the form to WhatsApp as a Flow. A published Flow can't be
 * edited at Meta, so publishing again creates a new one and retires the old.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const { accountId } = await requireRole('admin')
    const db = supabaseAdmin()
    const form = await loadForm(db, accountId, id)
    if (!form) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

    const problems = validateForm(form.definition)
    if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 400 })

    const creds = await loadWabaCredentials(db, accountId)
    if (!creds.ok) return creds.response

    const result = await publishFlow(creds.wabaId, creds.accessToken, {
      name: `${form.name.trim()} (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`,
      category: form.category,
      flowJson: buildFlowJson(form.definition),
    })

    if ('error' in result) {
      await db.from('wa_forms').update({ status: form.meta_flow_id ? form.status : 'error', last_error: result.error }).eq('id', form.id)
      return NextResponse.json({ error: result.error }, { status: 502 })
    }

    const { error } = await db
      .from('wa_forms')
      .update({
        status: 'published',
        meta_flow_id: result.flowId,
        published_definition: form.definition,
        published_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('id', form.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    if (form.meta_flow_id && form.meta_flow_id !== result.flowId) {
      await deprecateFlow(form.meta_flow_id, creds.accessToken)
    }
    return NextResponse.json({ status: 'published', metaFlowId: result.flowId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
