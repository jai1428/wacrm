import type { SupabaseClient } from '@supabase/supabase-js'

import { findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

import { getPath, normalizePhone, resolveParams, type HookMapping } from './inbound'
import type { HookRow, ProcessResult } from './process'
import { shiprocketOrderPhone } from './shiprocket'
import { resolveShipment, SHIP_STAGES, type ShippingConfig } from './shipping'

interface ShipmentRow {
  id: string
  contact_id: string | null
  stages_sent: string[]
}

/** Handles one tracking event for a shipping webhook (roadmap #27). */
export async function processShipping(
  db: SupabaseClient,
  hook: HookRow,
  payload: unknown,
  mapping: HookMapping,
  cfg: ShippingConfig,
): Promise<ProcessResult> {
  const s = resolveShipment(payload, cfg)
  if (s.problem) return { status: 'error', message: s.problem, contactId: null }

  // The shipment we already know, by AWB first, then order number.
  let existing: ShipmentRow | null = null
  if (s.awb) {
    const { data } = await db.from('shipments').select('id, contact_id, stages_sent').eq('account_id', hook.account_id).eq('awb', s.awb).maybeSingle()
    existing = (data as ShipmentRow | null) ?? null
  }
  if (!existing && s.order) {
    const { data } = await db
      .from('shipments')
      .select('id, contact_id, stages_sent')
      .eq('account_id', hook.account_id)
      .eq('order_ref', s.order)
      .order('last_event_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    existing = (data as ShipmentRow | null) ?? null
  }

  // Who it's for: the request, an earlier update, or Shiprocket.
  let contactId = existing?.contact_id ?? null
  let phone: string | null = null
  const rawPhone = getPath(payload, mapping.phone)
  if (rawPhone) phone = normalizePhone(rawPhone, mapping.country_code)
  // An order from a connected Shopify or WooCommerce store (roadmap #26).
  if (!phone && !contactId && s.order) {
    const ref = s.order.replace(/^#/, '')
    const { data } = await db
      .from('store_orders')
      .select('contact_id')
      .eq('account_id', hook.account_id)
      .in('order_number', [ref, `#${ref}`])
      .not('contact_id', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    contactId = (data?.contact_id as string | undefined) ?? null
  }
  if (!phone && !contactId && cfg.phone_lookup === 'shiprocket' && s.providerOrder) {
    const p = await shiprocketOrderPhone(db, hook.account_id, s.providerOrder)
    if (p) phone = normalizePhone(p, mapping.country_code)
  }
  if (phone && !contactId) {
    const auditUserId = await resolveAuditUserId(db, hook.account_id)
    const name = getPath(payload, mapping.name)
    const c = await findOrCreateContact(db, hook.account_id, auditUserId, { phone, name: name || null })
    contactId = c.id
    if (c.created) await db.from('contacts').update({ lead_source: 'integration' }).eq('id', c.id)
  }

  const row = {
    account_id: hook.account_id,
    hook_id: hook.id,
    contact_id: contactId,
    awb: s.awb || null,
    order_ref: s.order || null,
    courier: s.courier || null,
    status: s.status,
    eta: s.eta || null,
    last_event_at: new Date().toISOString(),
  }
  let shipmentId: string
  let stagesSent: string[] = existing?.stages_sent ?? []
  if (existing) {
    await db.from('shipments').update(row).eq('id', existing.id)
    shipmentId = existing.id
  } else {
    const { data, error } = await db.from('shipments').insert(row).select('id, stages_sent').single()
    if (error || !data) return { status: 'error', message: 'The shipment could not be saved.', contactId }
    shipmentId = data.id
    stagesSent = data.stages_sent ?? []
  }

  const label = s.stage ? SHIP_STAGES.find((x) => x.key === s.stage)?.label : null
  const stageCfg = s.stage ? cfg.stages.find((x) => x.key === s.stage) : undefined
  if (!s.stage || !stageCfg?.template) {
    return { status: 'ok', message: `${s.awb || s.order}: ${s.status}${label ? ` (${label}, no message set)` : ''}`, contactId }
  }
  if (stagesSent.includes(s.stage)) {
    return { status: 'ok', message: `${s.awb || s.order}: ${s.status} (${label} message already sent)`, contactId }
  }
  if (!contactId) {
    const why =
      cfg.phone_lookup === 'shiprocket'
        ? 'Shiprocket did not give a phone number for this order. Check the Shiprocket API user on this page.'
        : 'This update has no phone number. Choose the phone field, connect your Shopify or WooCommerce store, or connect a Shiprocket API user.'
    return { status: 'partial', message: `${s.awb || s.order}: ${s.status}. ${why}`, contactId: null }
  }

  // Claim the stage first so two quick updates can't both send it.
  const claimed = [...stagesSent, s.stage]
  const { data: won } = await db
    .from('shipments')
    .update({ stages_sent: claimed })
    .eq('id', shipmentId)
    .not('stages_sent', 'cs', `{${s.stage}}`)
    .select('id')
  if (!won || won.length === 0) return { status: 'ok', message: `${s.awb || s.order}: ${label} message already sent`, contactId }

  try {
    const { data: contact } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
    const digits = (contact?.phone ?? '').replace(/\D/g, '')
    const conv = await resolveConversationByPhone(db, hook.account_id, `+${digits}`, contact?.name ?? null)
    await sendMessageToConversation(db, hook.account_id, {
      conversationId: conv.conversationId,
      messageType: 'template',
      templateName: stageCfg.template.name,
      templateLanguage: stageCfg.template.language,
      templateParams: resolveParams(payload, stageCfg.template.params, contact?.name ?? '', undefined, s),
    })
    return { status: 'ok', message: `${s.awb || s.order}: ${label}, sent "${stageCfg.template.name}"`, contactId }
  } catch (err) {
    // Let a later update try again.
    await db.from('shipments').update({ stages_sent: stagesSent }).eq('id', shipmentId)
    const why = err instanceof Error ? err.message : 'not sent'
    return { status: 'partial', message: `${s.awb || s.order}: ${label} message not sent: ${why}`.slice(0, 500), contactId }
  }
}
