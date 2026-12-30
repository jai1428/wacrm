import type { SupabaseClient } from '@supabase/supabase-js'

import { addContactTags, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { checkFieldValue, type FieldType } from '@/lib/custom-fields/field-types'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

import { processShipping } from './shipping-process'
import { asShipping } from './shipping'
import { asStore, type StoreHeaders } from './store'
import { processStore } from './store-process'
import { asMapping, formatBookingTime, reminderTimes, resolveBooking, resolveParams, resolveRequest, type BookingContext } from './inbound'
import { BRAND } from '@/lib/brand'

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
export async function processHookRequest(
  db: SupabaseClient,
  hook: HookRow,
  payload: unknown,
  headers: StoreHeaders = { topic: '', shop: '' },
): Promise<ProcessResult> {
  if (!hook.enabled) return { status: 'off', message: 'This webhook is turned off.', contactId: null }

  const mapping = asMapping(hook.mapping)
  // Until the phone field is chosen, or while capturing a new sample,
  // requests are samples to map from.
  const listening = hook.listening_until ? new Date(hook.listening_until).getTime() > Date.now() : false
  const shipping = asShipping(mapping.shipping)
  const store = asStore(mapping.store)
  if ((!mapping.phone && !shipping?.status_path && !store) || listening) {
    await db
      .from('inbound_hooks')
      .update({ sample_payload: payload, sample_at: new Date().toISOString(), listening_until: null })
      .eq('id', hook.id)
    return { status: 'sample', message: `Sample received. Map its fields in ${BRAND.name}.`, contactId: null }
  }

  // Shopify / WooCommerce: orders and abandoned checkouts.
  if (store) return processStore(db, hook, payload, mapping, store, headers)

  // Shipping updates: phone optional, one message per stage.
  if (shipping) return processShipping(db, hook, payload, mapping, shipping)

  // A cancelled booking stops its reminders; no contact or phone needed.
  if (mapping.booking) {
    const early = resolveBooking(payload, mapping.booking, '')
    if (early.canceled) {
      if (!early.externalId) return { status: 'error', message: 'Cancellation without a booking ID.', contactId: null }
      const { data: rows } = await db
        .from('bookings')
        .update({ status: 'canceled', canceled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('account_id', hook.account_id)
        .eq('external_id', early.externalId)
        .select('id, contact_id')
      const ids = (rows ?? []).map((r) => r.id as string)
      if (ids.length) {
        await db.from('booking_reminders').update({ status: 'skipped', last_error: 'Booking cancelled' }).in('booking_id', ids).eq('status', 'pending')
      }
      return {
        status: 'ok',
        message: ids.length ? 'Booking cancelled, reminders stopped' : `Cancellation for a booking ${BRAND.name} did not have`,
        contactId: (rows?.[0]?.contact_id as string | undefined) ?? null,
      }
    }
  }

  const pre = resolveRequest(payload, mapping)
  if (pre.problem || !pre.phone) return { status: 'error', message: pre.problem ?? 'No phone number.', contactId: null }
  const phone = pre.phone
  let req = pre

  const auditUserId = await resolveAuditUserId(db, hook.account_id)
  const contact = await findOrCreateContact(db, hook.account_id, auditUserId, {
    phone,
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

  // Bookings: keep the booking and queue its reminders.
  let booking: BookingContext | undefined
  if (mapping.booking) {
    const b = resolveBooking(payload, mapping.booking, `${hook.id}:${phone}:${getStart(payload, mapping.booking.start_path)}`)
    if (b.problem || !b.startAt) notes.push(b.problem ?? 'No booking time.')
    else {
      booking = { time: formatBookingTime(b.startAt, mapping.booking.time_zone), title: b.title, link: b.link }
      const { data: row, error } = await db
        .from('bookings')
        .upsert(
          {
            account_id: hook.account_id,
            hook_id: hook.id,
            contact_id: contact.id,
            external_id: b.externalId,
            title: b.title || null,
            start_at: b.startAt,
            link: b.link || null,
            time_zone: mapping.booking.time_zone,
            status: 'booked',
            canceled_at: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'account_id,external_id' },
        )
        .select('id')
        .single()
      if (error || !row) notes.push('The booking could not be saved.')
      else {
        // Same booking sent again (or moved): replace what's still pending.
        await db.from('booking_reminders').delete().eq('booking_id', row.id).eq('status', 'pending')
        const due = reminderTimes(b.startAt, mapping.booking.reminders)
        if (due.length) {
          const { error: remErr } = await db.from('booking_reminders').insert(
            due.map((d) => {
              const r = mapping.booking!.reminders[d.index]
              return {
                account_id: hook.account_id,
                booking_id: row.id,
                send_at: d.sendAt,
                minutes_before: r.minutes_before,
                template_name: r.template.name,
                template_language: r.template.language,
                params: resolveParams(payload, r.template.params, req.name, booking),
              }
            }),
          )
          if (remErr) notes.push('Reminders could not be scheduled.')
        }
      }
      // Template variables can now include the booking.
      req = resolveRequest(payload, mapping, booking)
    }
  }

  if (mapping.template) {
    try {
      const conv = await resolveConversationByPhone(db, hook.account_id, phone, req.name || null)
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

  const did = [
    contact.created ? 'New contact' : 'Contact updated',
    booking ? `booking ${booking.time}` : null,
    mapping.template ? `sent "${mapping.template.name}"` : null,
  ]
    .filter(Boolean)
    .join(', ')
  return notes.length
    ? { status: 'partial', message: `${did}. ${notes.join(' ')}`.slice(0, 500), contactId: contact.id }
    : { status: 'ok', message: did, contactId: contact.id }
}

function getStart(payload: unknown, path: string | undefined): string {
  if (!path) return ''
  let cur: unknown = payload
  for (const key of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return ''
    cur = (cur as Record<string, unknown>)[key]
  }
  return typeof cur === 'string' || typeof cur === 'number' ? String(cur) : ''
}
