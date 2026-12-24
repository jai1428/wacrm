import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadForm } from '@/lib/forms/load'
import { sendFlowMessage } from '@/lib/forms/meta'
import { loadAccountMetaCredentials } from '@/lib/flows/meta-send'
import { persistBotMessage, resolveEngineRecipient, sendWithPhoneVariants } from '@/lib/whatsapp/engine-send'

/**
 * POST /api/forms/send { formId, conversationId } (agent) → { sendId }
 *
 * Sends a published form in a chat. WhatsApp only allows it while the
 * 24-hour window is open, like any free-form message.
 */
export async function POST(request: Request) {
  try {
    const { userId, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as { formId?: unknown; conversationId?: unknown }
    const formId = typeof body.formId === 'string' ? body.formId : ''
    const conversationId = typeof body.conversationId === 'string' ? body.conversationId : ''
    if (!formId || !conversationId) return NextResponse.json({ error: 'Pick a form and a chat.' }, { status: 400 })

    const db = supabaseAdmin()
    const form = await loadForm(db, accountId, formId)
    if (!form || form.archived) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })
    if (form.status !== 'published' || !form.meta_flow_id || !form.published_definition) {
      return NextResponse.json({ error: 'Publish this form before sending it.' }, { status: 400 })
    }

    const { data: conv } = await db
      .from('conversations')
      .select('id, contact_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!conv?.contact_id) return NextResponse.json({ error: 'Chat not found.' }, { status: 404 })

    const { data: send, error: sendErr } = await db
      .from('wa_form_sends')
      .insert({
        account_id: accountId,
        form_id: form.id,
        contact_id: conv.contact_id,
        conversation_id: conv.id,
        meta_flow_id: form.meta_flow_id,
        fields: form.published_definition.fields,
        sent_by: userId,
      })
      .select('id')
      .single()
    if (sendErr || !send) return NextResponse.json({ error: sendErr?.message ?? 'Could not send.' }, { status: 500 })

    try {
      const recipient = await resolveEngineRecipient(db, { accountId, conversationId: conv.id, contactId: conv.contact_id })
      const creds = await loadAccountMetaCredentials(db, accountId)
      const waMessageId = await sendWithPhoneVariants(db, recipient, (phone) =>
        sendFlowMessage(creds.accessToken, {
          phoneNumberId: creds.phoneNumberId,
          to: phone,
          flowId: form.meta_flow_id!,
          flowToken: send.id,
          buttonLabel: form.button_label,
          body: form.message_body,
        }),
      )
      const preview = `Form: ${form.definition.title || form.name}`
      await persistBotMessage(db, {
        accountId,
        conversationId: conv.id,
        row: {
          sender_type: 'agent',
          sender_id: userId,
          content_type: 'text',
          content_text: `${form.message_body}\n\n[${form.button_label}] ${preview}`,
          message_id: waMessageId,
          status: 'sent',
        },
        lastMessageText: preview,
      })
      await db.from('contact_events').insert({
        account_id: accountId,
        contact_id: conv.contact_id,
        actor_user_id: userId,
        kind: 'form_sent',
        detail: { form: form.name },
      })
      return NextResponse.json({ sendId: send.id })
    } catch (err) {
      await db.from('wa_form_sends').delete().eq('id', send.id)
      const message = err instanceof Error ? err.message : 'Could not send the form.'
      return NextResponse.json({ error: message }, { status: 502 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
