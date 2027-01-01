// Meta Lead Ads (roadmap #72): turns a lead form submission into a
// contact. Server only; every entry point is idempotent per leadgen_id.

import type { SupabaseClient } from '@supabase/supabase-js'

import { BRAND } from '@/lib/brand'
import { addContactTags, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { checkFieldValue, type FieldType } from '@/lib/custom-fields/field-types'
import { resolveParams, type ParamSource } from '@/lib/integrations/inbound'
import type { MessengerPageRow } from '@/lib/messenger/server'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

import { explainLeadAdsError, fetchForms, fetchLead, type GraphForm } from './api'
import {
  answersText,
  asFormSettings,
  extractLead,
  leadPlatform,
  leadRecord,
  leadSource,
  type FormQuestion,
  type GraphLead,
} from './leads'

export interface FormRow {
  id: string
  account_id: string
  page_id: string
  form_id: string
  name: string | null
  status: string | null
  questions: FormQuestion[]
  enabled: boolean
  tag_names: string[]
  field_map: Record<string, string>
  template: unknown
  leads_received: number
  last_lead_at: string | null
  last_polled_at: string | null
  imported_at: string | null
}

export const FORM_COLUMNS =
  'id, account_id, page_id, form_id, name, status, questions, enabled, tag_names, field_map, template, leads_received, last_lead_at, last_polled_at, imported_at'

/** Saves the Page's forms (new ones start switched on); returns them all. */
export async function syncForms(db: SupabaseClient, page: MessengerPageRow): Promise<FormRow[]> {
  const forms: GraphForm[] = await fetchForms(page.token, page.page_id)
  if (forms.length) {
    const rows = forms.map((f) => ({
      account_id: page.account_id,
      page_id: page.page_id,
      form_id: String(f.id),
      name: (f.name ?? '').slice(0, 300) || null,
      status: (f.status ?? '').slice(0, 40) || null,
      questions: (f.questions ?? [])
        .filter((q) => q && typeof q.key === 'string')
        .map((q) => ({ key: q.key, label: q.label ?? null, type: q.type ?? null })),
      updated_at: new Date().toISOString(),
    }))
    const { error } = await db.from('lead_ad_forms').upsert(rows, { onConflict: 'account_id,form_id' })
    if (error) throw new Error(error.message)
  }
  const { data } = await db
    .from('lead_ad_forms')
    .select(FORM_COLUMNS)
    .eq('account_id', page.account_id)
    .eq('page_id', page.page_id)
    .order('created_at', { ascending: false })
  return (data ?? []) as FormRow[]
}

async function loadForm(db: SupabaseClient, page: MessengerPageRow, formId: string): Promise<FormRow | null> {
  const find = async () => {
    const { data } = await db.from('lead_ad_forms').select(FORM_COLUMNS).eq('account_id', page.account_id).eq('form_id', formId).maybeSingle()
    return (data as FormRow | null) ?? null
  }
  const found = await find()
  if (found) return found
  // A form made after the last sync: read the Page's forms again.
  try {
    await syncForms(db, page)
  } catch {
    // Keep going with an unnamed form.
  }
  const again = await find()
  if (again) return again
  const { data } = await db
    .from('lead_ad_forms')
    .upsert({ account_id: page.account_id, page_id: page.page_id, form_id: formId }, { onConflict: 'account_id,form_id' })
    .select(FORM_COLUMNS)
    .maybeSingle()
  return (data as FormRow | null) ?? null
}

export type LeadVia = 'webhook' | 'poll' | 'import'

export interface LeadOutcome {
  status: 'ok' | 'partial' | 'no_phone' | 'error' | 'off' | 'duplicate'
  message: string
  contactId: string | null
}

/**
 * Handles one lead. `lead` can be passed when it was already read (a poll
 * or an import reads whole pages of leads); otherwise it is fetched.
 */
export async function processLead(
  db: SupabaseClient,
  page: MessengerPageRow,
  leadgenId: string,
  formId: string,
  via: LeadVia,
  lead?: GraphLead,
): Promise<LeadOutcome> {
  const { data: seen } = await db
    .from('lead_ad_leads')
    .select('status, contact_id')
    .eq('account_id', page.account_id)
    .eq('leadgen_id', leadgenId)
    .maybeSingle()
  // Saved leads are never handled twice; failed or switched-off ones may be retried.
  if (seen && (seen.status === 'ok' || seen.status === 'partial' || seen.status === 'no_phone')) {
    return { status: 'duplicate', message: 'Already received', contactId: (seen.contact_id as string | null) ?? null }
  }

  const form = await loadForm(db, page, formId)
  const settings = asFormSettings(form ?? {})

  let full: GraphLead
  try {
    full = lead ?? (await fetchLead(page.token, leadgenId))
  } catch (err) {
    const message = explainLeadAdsError(err)
    await saveLead(db, page, { leadgenId, formId, via, status: 'error', message, lead: { id: leadgenId } })
    return { status: 'error', message, contactId: null }
  }

  const contact = extractLead(full.field_data, form?.questions ?? [])
  if (!settings.enabled) {
    await saveLead(db, page, { leadgenId, formId, via, status: 'off', message: `This form is switched off in ${BRAND.name}.`, lead: full, contact })
    return { status: 'off', message: 'Form switched off', contactId: null }
  }
  if (!contact.phone) {
    const message = contact.rawPhone ? `"${contact.rawPhone}" isn't a phone number.` : 'The form has no phone number.'
    await saveLead(db, page, { leadgenId, formId, via, status: 'no_phone', message, lead: full, contact })
    await bumpForm(db, form, full)
    return { status: 'no_phone', message, contactId: null }
  }

  const notes: string[] = []
  let contactId: string
  let created = false
  try {
    const auditUserId = page.ownerUserId || (await resolveAuditUserId(db, page.account_id))
    const c = await findOrCreateContact(db, page.account_id, auditUserId, {
      phone: contact.phone,
      name: contact.name || null,
      email: contact.email || null,
    })
    contactId = c.id
    created = c.created

    if (!created && (contact.name || contact.email)) {
      const { data: row } = await db.from('contacts').select('name, phone, email').eq('id', contactId).maybeSingle()
      const patch: Record<string, string> = {}
      if (contact.name && row && (!row.name || row.name === row.phone)) patch.name = contact.name
      if (contact.email && row && !row.email) patch.email = contact.email
      if (Object.keys(patch).length) await db.from('contacts').update(patch).eq('id', contactId)
    }
    if (created) {
      await db.from('contacts').update({ lead_source: leadSource(full.platform) }).eq('id', contactId)
    }

    // History line on the contact.
    await db.rpc('log_contact_event', {
      p_account: page.account_id,
      p_contact: contactId,
      p_kind: 'lead_form',
      p_detail: {
        platform: leadPlatform(full.platform),
        form: form?.name ?? '',
        campaign: full.campaign_name ?? '',
        ad: full.ad_name ?? '',
      },
    })

    // Every answer as a note, so nothing from the form is lost.
    const text = answersText(contact.answers)
    const header = [form?.name ? `Lead form: ${form.name}` : 'Lead form', full.campaign_name, full.ad_name].filter(Boolean).join(' · ')
    await db.from('contact_notes').insert({
      contact_id: contactId,
      account_id: page.account_id,
      user_id: auditUserId,
      note_text: `${header}${text ? `\n${text}` : ''}`.slice(0, 5000),
    })

    // Answers the admin mapped to contact fields.
    const mapped = Object.entries(settings.fieldMap)
      .map(([key, fieldId]) => ({ fieldId, value: contact.answers.find((a) => a.key === key)?.value ?? '' }))
      .filter((m) => m.value)
    if (mapped.length) {
      const { data: defs } = await db
        .from('custom_fields')
        .select('id, field_name, field_type, field_options')
        .eq('account_id', page.account_id)
        .eq('entity', 'contact')
        .in('id', mapped.map((m) => m.fieldId))
      const byId = new Map(
        ((defs ?? []) as { id: string; field_name: string; field_type: FieldType; field_options: Record<string, unknown> }[]).map((d) => [d.id, d]),
      )
      const rows: { contact_id: string; custom_field_id: string; value: string }[] = []
      for (const m of mapped) {
        const def = byId.get(m.fieldId)
        if (!def) continue
        const checked = checkFieldValue(def, def.field_type === 'multiselect' ? JSON.stringify(m.value.split(/\s*,\s*/)) : m.value)
        if (checked.error || !checked.value) notes.push(`${def.field_name}: ${checked.error ?? 'empty'}`)
        else rows.push({ contact_id: contactId, custom_field_id: def.id, value: checked.value })
      }
      if (rows.length) {
        const { error } = await db.from('contact_custom_values').upsert(rows, { onConflict: 'contact_id,custom_field_id' })
        if (error) notes.push('Some fields could not be saved.')
      }
    }

    if (settings.tagNames.length) {
      try {
        await addContactTags(db, page.account_id, auditUserId, contactId, settings.tagNames)
      } catch {
        notes.push('Tags could not be added.')
      }
    }
  } catch (err) {
    const message = (err instanceof Error ? err.message : 'The contact could not be saved.').slice(0, 500)
    await saveLead(db, page, { leadgenId, formId, via, status: 'error', message, lead: full, contact })
    return { status: 'error', message, contactId: null }
  }

  const record = leadRecord(full, contact, form?.name ?? null)

  // Optional WhatsApp greeting. Never for imported (old) leads.
  let greeted = false
  if (settings.template && via !== 'import') {
    try {
      const conv = await resolveConversationByPhone(db, page.account_id, contact.phone, contact.name || null)
      await sendMessageToConversation(db, page.account_id, {
        conversationId: conv.conversationId,
        messageType: 'template',
        templateName: settings.template.name,
        templateLanguage: settings.template.language,
        templateParams: resolveParams(record, settings.template.params as ParamSource[], contact.name),
      })
      greeted = true
    } catch (err) {
      notes.push(`Greeting not sent: ${err instanceof Error ? err.message : 'unknown error'}`)
    }
  }

  const status = notes.length ? 'partial' : 'ok'
  const message = [created ? 'New contact' : 'Contact updated', greeted ? `sent "${settings.template?.name}"` : null, ...notes]
    .filter(Boolean)
    .join('. ')
    .slice(0, 500)
  await saveLead(db, page, { leadgenId, formId, via, status, message, lead: full, contact, contactId })
  await bumpForm(db, form, full)

  await dispatchWebhookEvent(db, page.account_id, 'lead.created', {
    lead_id: leadgenId,
    contact_id: contactId,
    contact_created: created,
    platform: leadPlatform(full.platform),
    form: { id: formId, name: form?.name ?? null },
    campaign: { id: full.campaign_id ?? null, name: full.campaign_name ?? null },
    ad: { id: full.ad_id ?? null, name: full.ad_name ?? null, adset_name: full.adset_name ?? null },
    is_organic: full.is_organic === true,
    created_time: full.created_time ?? null,
    name: contact.name || null,
    phone: contact.phone,
    email: contact.email || null,
    city: contact.city || null,
    answers: contact.answers,
    imported: via === 'import',
  })

  return { status, message, contactId }
}

async function saveLead(
  db: SupabaseClient,
  page: MessengerPageRow,
  p: {
    leadgenId: string
    formId: string
    via: LeadVia
    status: 'ok' | 'partial' | 'no_phone' | 'error' | 'off'
    message: string
    lead: GraphLead
    contact?: ReturnType<typeof extractLead>
    contactId?: string
  },
) {
  const created = p.lead.created_time ? new Date(p.lead.created_time) : new Date()
  const cut = (v: string | undefined | null, n: number) => (v ? v.slice(0, n) : null)
  await db.from('lead_ad_leads').upsert(
    {
      account_id: page.account_id,
      leadgen_id: p.leadgenId,
      page_id: page.page_id,
      form_id: p.formId,
      ad_id: cut(p.lead.ad_id, 40),
      ad_name: cut(p.lead.ad_name, 400),
      adset_name: cut(p.lead.adset_name, 400),
      campaign_id: cut(p.lead.campaign_id, 40),
      campaign_name: cut(p.lead.campaign_name, 400),
      platform: p.lead.platform ? leadPlatform(p.lead.platform) : null,
      is_organic: p.lead.is_organic === true,
      answers: p.contact?.answers ?? [],
      name: cut(p.contact?.name, 200),
      phone: cut(p.contact?.phone ?? p.contact?.rawPhone, 30),
      email: cut(p.contact?.email, 200),
      contact_id: p.contactId ?? null,
      status: p.status,
      message: p.message.slice(0, 500),
      via: p.via,
      lead_time: Number.isNaN(created.getTime()) ? new Date().toISOString() : created.toISOString(),
    },
    { onConflict: 'account_id,leadgen_id' },
  )
}

async function bumpForm(db: SupabaseClient, form: FormRow | null, lead: GraphLead) {
  if (!form) return
  const at = lead.created_time && !Number.isNaN(new Date(lead.created_time).getTime()) ? new Date(lead.created_time).toISOString() : new Date().toISOString()
  await db
    .from('lead_ad_forms')
    .update({
      leads_received: (form.leads_received ?? 0) + 1,
      last_lead_at: !form.last_lead_at || at > form.last_lead_at ? at : form.last_lead_at,
    })
    .eq('id', form.id)
  form.leads_received = (form.leads_received ?? 0) + 1
}
