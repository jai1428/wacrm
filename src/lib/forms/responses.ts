import type { SupabaseClient } from '@supabase/supabase-js'

import { checkFieldValue, type FieldType } from '@/lib/custom-fields/field-types'
import { engineSendText } from '@/lib/flows/meta-send'

import { answerForField, parseFormResponse, type FormAnswer, type FormField } from './form-def'

export interface RecordFormResponseArgs {
  accountId: string
  contactId: string
  conversationId: string
  /** Our messages row for the submission, to show the answers in the chat. */
  messageRowId: string | null
  waMessageId: string
  responseJson: string
}

/** The chat bubble text for a submission. */
export function responseSummary(formName: string, answers: FormAnswer[]): string {
  const lines = answers.map((a) => `${a.label}: ${a.text}`)
  return [`Filled in the form "${formName}"`, ...lines].join('\n').slice(0, 4000)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Contact updates for answers that go to the name or email. */
export function contactPatch(answers: FormAnswer[], current: { name: string | null; phone: string | null }) {
  const patch: Record<string, string> = {}
  for (const a of answers) {
    if (a.target === 'email' && EMAIL.test(a.text)) patch.email = a.text.toLowerCase()
    // Only fill in a name we don't have yet (or one that is just the number).
    if (a.target === 'name' && a.text.length <= 120) {
      const name = (current.name ?? '').trim()
      const digits = name.replace(/\D/g, '')
      if (!name || (digits.length >= 6 && current.phone?.replace(/\D/g, '').endsWith(digits))) patch.name = a.text
    }
  }
  return patch
}

/**
 * Saves a filled-in WhatsApp form (roadmap #24): keeps the answers, puts
 * them on the contact, applies the form's tag and outcome and sends its
 * thank-you message. Best effort: never throws into the webhook.
 */
export async function recordFormResponse(db: SupabaseClient, args: RecordFormResponseArgs): Promise<void> {
  try {
    let token: string | null = null
    try {
      const raw = JSON.parse(args.responseJson) as { flow_token?: unknown }
      token = typeof raw?.flow_token === 'string' ? raw.flow_token : null
    } catch {
      return
    }
    if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return

    const { data: send } = await db
      .from('wa_form_sends')
      .select('id, form_id, contact_id, fields, wa_forms(name, on_submit_tag_id, on_submit_disposition_id, thank_you_text)')
      .eq('id', token)
      .eq('account_id', args.accountId)
      .maybeSingle()
    if (!send) return
    const form = (send as unknown as {
      wa_forms: { name: string; on_submit_tag_id: string | null; on_submit_disposition_id: string | null; thank_you_text: string | null } | null
    }).wa_forms
    if (!form) return

    const parsed = parseFormResponse(args.responseJson, (send.fields ?? []) as FormField[])
    if (!parsed) return
    const answers = parsed.answers

    const { data: inserted, error } = await db
      .from('wa_form_responses')
      .upsert(
        {
          account_id: args.accountId,
          form_id: send.form_id,
          send_id: send.id,
          contact_id: args.contactId,
          conversation_id: args.conversationId,
          answers,
          wa_message_id: args.waMessageId,
        },
        { onConflict: 'account_id,wa_message_id', ignoreDuplicates: true },
      )
      .select('id')
    if (error) {
      console.error('[forms] response save failed:', error.message)
      return
    }
    if (!inserted || inserted.length === 0) return // Meta resent the same webhook

    await db.from('wa_form_sends').update({ responded_at: new Date().toISOString() }).eq('id', send.id)
    if (args.messageRowId) {
      await db.from('messages').update({ content_text: responseSummary(form.name, answers) }).eq('id', args.messageRowId)
    }

    // Name and email.
    const { data: contact } = await db.from('contacts').select('name, phone').eq('id', args.contactId).maybeSingle()
    const patch = contactPatch(answers, { name: contact?.name ?? null, phone: contact?.phone ?? null })
    if (Object.keys(patch).length) await db.from('contacts').update(patch).eq('id', args.contactId)

    // Custom fields.
    const fieldIds = answers
      .map((a) => (typeof a.target === 'string' && a.target.startsWith('custom:') ? a.target.slice(7) : null))
      .filter((x): x is string => !!x)
    if (fieldIds.length) {
      const { data: defs } = await db
        .from('custom_fields')
        .select('id, field_name, field_type, field_options')
        .eq('account_id', args.accountId)
        .eq('entity', 'contact')
        .in('id', fieldIds)
      const byId = new Map(
        ((defs ?? []) as { id: string; field_name: string; field_type: FieldType; field_options: Record<string, unknown> }[]).map((d) => [d.id, d]),
      )
      const rows: { contact_id: string; custom_field_id: string; value: string }[] = []
      for (const a of answers) {
        const id = typeof a.target === 'string' && a.target.startsWith('custom:') ? a.target.slice(7) : null
        const def = id ? byId.get(id) : undefined
        if (!def) continue
        const checked = checkFieldValue(def, answerForField(a, def.field_type))
        if (!checked.error && checked.value) rows.push({ contact_id: args.contactId, custom_field_id: def.id, value: checked.value })
      }
      if (rows.length) {
        const { error: valErr } = await db.from('contact_custom_values').upsert(rows, { onConflict: 'contact_id,custom_field_id' })
        if (valErr) console.error('[forms] field save failed:', valErr.message)
      }
    }

    await db.from('contact_events').insert({
      account_id: args.accountId,
      contact_id: args.contactId,
      kind: 'form_submitted',
      detail: { form: form.name },
    })

    if (form.on_submit_tag_id) {
      await db.from('contact_tags').upsert({ contact_id: args.contactId, tag_id: form.on_submit_tag_id }, { onConflict: 'contact_id,tag_id', ignoreDuplicates: true })
    }
    if (form.on_submit_disposition_id) {
      await db.from('contacts').update({ disposition_id: form.on_submit_disposition_id }).eq('id', args.contactId)
    }

    const thanks = form.thank_you_text?.trim()
    if (thanks) {
      const { data: account } = await db.from('accounts').select('owner_user_id').eq('id', args.accountId).maybeSingle()
      if (account?.owner_user_id) {
        await engineSendText({
          accountId: args.accountId,
          userId: account.owner_user_id,
          conversationId: args.conversationId,
          contactId: args.contactId,
          text: thanks,
        }).catch((err) => console.error('[forms] thank-you send failed:', err))
      }
    }
  } catch (err) {
    console.error('[forms] response handling failed:', err)
  }
}
