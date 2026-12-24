import type { SupabaseClient } from '@supabase/supabase-js'

import { addContactTags, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { checkFieldValue, type FieldType } from '@/lib/custom-fields/field-types'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

import { asMapping, resolveRequest } from './inbound'

export interface HookRow {
  id: string
  account_id: string
  name: string
  enabled: boolean
  mapping: unknown
  sample_payload: unknown
  listening_until: string | null
}

export interface ProcessResult {
  status: 'sample' | 'ok' | 'partial' | 'error' | 'off'
  message: string
  contactId: string | null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Handles one request to an incoming webhook (roadmap #29). */
export async function processHookRequest(db: SupabaseClient, hook: HookRow, payload: unknown): Promise<ProcessResult> {
  if (!hook.enabled) return { status: 'off', message: 'This webhook is turned off.', contactId: null }

  const mapping = asMapping(hook.mapping)
  // Until the phone field is chosen, or while capturing a new sample,
  // requests are samples to map from.
  const listening = hook.listening_until ? new Date(hook.listening_until).getTime() > Date.now() : false
  if (!mapping.phone || listening) {
    await db
      .from('inbound_hooks')
      .update({ sample_payload: payload, sample_at: new Date().toISOString(), listening_until: null })
      .eq('id', hook.id)
    return { status: 'sample', message: 'Sample received. Map its fields in Metawox.', contactId: null }
  }

  const req = resolveRequest(payload, mapping)
  if (req.problem || !req.phone) return { status: 'error', message: req.problem ?? 'No phone number.', contactId: null }

  const auditUserId = await resolveAuditUserId(db, hook.account_id)
  const contact = await findOrCreateContact(db, hook.account_id, auditUserId, {
    phone: req.phone,
    name: req.name || null,
    email: EMAIL.test(req.email) ? req.email.toLowerCase() : null,
  })

  const notes: string[] = []

  // Fill in a name or email we didn't have.
  if (!contact.created && (req.name || EMAIL.test(req.email))) {
    const { data: row } = await db.from('contacts').select('name, phone, email').eq('id', contact.id).maybeSingle()
    const patch: Record<string, string> = {}
    if (req.name && row && (!row.name || row.name === row.phone)) patch.name = req.name
    if (EMAIL.test(req.email) && row && !row.email) patch.email = req.email.toLowerCase()
    if (Object.keys(patch).length) await db.from('contacts').update(patch).eq('id', contact.id)
  }
  if (contact.created) {
    await db.from('contacts').update({ lead_source: 'integration' }).eq('id', contact.id)
  }

  if (req.fields.length) {
    const { data: defs } = await db
      .from('custom_fields')
      .select('id, field_name, field_type, field_options')
      .eq('account_id', hook.account_id)
      .eq('entity', 'contact')
      .in('id', req.fields.map((f) => f.field_id))
    const byId = new Map(
      ((defs ?? []) as { id: string; field_name: string; field_type: FieldType; field_options: Record<string, unknown> }[]).map((d) => [d.id, d]),
    )
    const rows: { contact_id: string; custom_field_id: string; value: string }[] = []
    for (const f of req.fields) {
      const def = byId.get(f.field_id)
      if (!def) continue
      const checked = checkFieldValue(def, def.field_type === 'multiselect' ? JSON.stringify(f.value.split(/\s*,\s*/)) : f.value)
      if (checked.error || !checked.value) notes.push(`${def.field_name}: ${checked.error ?? 'empty'}`)
      else rows.push({ contact_id: contact.id, custom_field_id: def.id, value: checked.value })
    }
    if (rows.length) {
      const { error } = await db.from('contact_custom_values').upsert(rows, { onConflict: 'contact_id,custom_field_id' })
      if (error) notes.push('Some fields could not be saved.')
    }
  }

  if (mapping.tag_names.length) {
    try {
      await addContactTags(db, hook.account_id, auditUserId, contact.id, mapping.tag_names)
    } catch {
      notes.push('Tags could not be added.')
    }
  }

  if (mapping.template) {
    try {
      const conv = await resolveConversationByPhone(db, hook.account_id, req.phone, req.name || null)
      await sendMessageToConversation(db, hook.account_id, {
        conversationId: conv.conversationId,
        messageType: 'template',
        templateName: mapping.template.name,
        templateLanguage: mapping.template.language,
        templateParams: req.params,
      })
    } catch (err) {
      const why = err instanceof Error ? err.message : 'Template not sent.'
      return { status: 'partial', message: `Contact saved, but the template wasn't sent: ${why}`.slice(0, 500), contactId: contact.id }
    }
  }

  const did = [contact.created ? 'New contact' : 'Contact updated', mapping.template ? `sent "${mapping.template.name}"` : null]
    .filter(Boolean)
    .join(', ')
  return notes.length
    ? { status: 'partial', message: `${did}. ${notes.join(' ')}`.slice(0, 500), contactId: contact.id }
    : { status: 'ok', message: did, contactId: contact.id }
}
