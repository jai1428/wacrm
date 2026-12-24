import type { SupabaseClient } from '@supabase/supabase-js'

import { addContactTags, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

import { normalizePhone, resolveParams, type HookMapping, type TemplateChoice } from './inbound'
import type { HookRow, ProcessResult } from './process'
import { readStore, STORE_EVENTS, storeVars, type StoreConfig, type StoreHeaders, type StoreRecord } from './store'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Orders older than this get no "order placed" message (old orders resent after connecting). */
const PLACED_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000

/** Sends an approved template to a contact's latest chat, or a new one. */
export async function sendStoreTemplate(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  template: { name: string; language: string },
  params: string[],
): Promise<void> {
  const { data: conv } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contactId)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()
  let conversationId = (conv?.id as string | undefined) ?? null
  if (!conversationId) {
    const { data: contact } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
    const digits = (contact?.phone ?? '').replace(/\D/g, '')
    if (!digits) throw new Error('The contact has no phone number.')
    conversationId = (await resolveConversationByPhone(db, accountId, `+${digits}`, contact?.name ?? null)).conversationId
  }
  await sendMessageToConversation(db, accountId, {
    conversationId,
    messageType: 'template',
    templateName: template.name,
    templateLanguage: template.language,
    templateParams: params,
  })
}

function label(key: string): string {
  return STORE_EVENTS.find((e) => e.key === key)?.label ?? key
}

/** Handles one Shopify or WooCommerce event (roadmap #26). */
export async function processStore(
  db: SupabaseClient,
  hook: HookRow,
  payload: unknown,
  mapping: HookMapping,
  cfg: StoreConfig,
  headers: StoreHeaders,
): Promise<ProcessResult> {
  const r = readStore(cfg.platform, payload, headers)
  if (!r) {
    // WooCommerce pings a new webhook with only its ID; keep it as the sample.
    await db.from('inbound_hooks').update({ sample_payload: payload, sample_at: new Date().toISOString() }).eq('id', hook.id)
    return { status: 'ok', message: 'Test ping received. Orders will show here once they come in.', contactId: null }
  }

  // The customer, if the order or checkout has a phone number.
  const phone = r.phone ? normalizePhone(r.phone, mapping.country_code) : null
  let contactId: string | null = null
  if (phone) {
    const auditUserId = await resolveAuditUserId(db, hook.account_id)
    const email = EMAIL.test(r.email) ? r.email.toLowerCase() : null
    const c = await findOrCreateContact(db, hook.account_id, auditUserId, { phone, name: r.name || null, email })
    contactId = c.id
    if (c.created) await db.from('contacts').update({ lead_source: 'integration' }).eq('id', c.id)
    else if (r.name || email) {
      const { data: row } = await db.from('contacts').select('name, phone, email').eq('id', c.id).maybeSingle()
      const patch: Record<string, string> = {}
      if (r.name && row && (!row.name || row.name === row.phone)) patch.name = r.name
      if (email && row && !row.email) patch.email = email
      if (Object.keys(patch).length) await db.from('contacts').update(patch).eq('id', c.id)
    }
    if (mapping.tag_names.length) {
      try {
        await addContactTags(db, hook.account_id, auditUserId, c.id, mapping.tag_names)
      } catch {
        /* tags are optional */
      }
    }
  }

  return r.kind === 'checkout' ? handleCheckout(db, hook, cfg, r, contactId, payload) : handleOrder(db, hook, cfg, r, contactId, payload)
}

function templateFor(cfg: StoreConfig, key: string): TemplateChoice | null {
  return cfg.events.find((e) => e.key === key)?.template ?? null
}

async function handleCheckout(db: SupabaseClient, hook: HookRow, cfg: StoreConfig, r: StoreRecord, contactId: string | null, payload: unknown): Promise<ProcessResult> {
  const now = new Date().toISOString()
  const ref = r.externalId.slice(0, 100)
  const { data: existing } = await db
    .from('store_carts')
    .select('id, status')
    .eq('account_id', hook.account_id)
    .eq('checkout_ref', ref)
    .maybeSingle()

  if (r.completed) {
    if (existing && (existing.status === 'open' || existing.status === 'sent')) {
      await db.from('store_carts').update({ status: 'recovered', recovered_at: now, updated_at: now }).eq('id', existing.id)
    }
    return { status: 'ok', message: 'Checkout completed', contactId }
  }
  if (existing && existing.status !== 'open') {
    return { status: 'ok', message: `Checkout updated (cart already ${existing.status})`, contactId }
  }
  if (!contactId) return { status: 'ok', message: 'Checkout started, no phone number yet', contactId: null }

  const tmpl = templateFor(cfg, 'cart_abandoned')
  // The wait counts from the customer's last change to the checkout.
  const sendAt = new Date(Date.now() + cfg.cart_delay_minutes * 60_000).toISOString()
  const vars = storeVars(r)
  const { data: contact } = await db.from('contacts').select('name').eq('id', contactId).maybeSingle()
  const row = {
    account_id: hook.account_id,
    hook_id: hook.id,
    contact_id: contactId,
    platform: cfg.platform,
    checkout_ref: ref,
    total: r.total || null,
    items: r.items || null,
    cart_link: r.cartLink || null,
    status: tmpl ? 'open' : 'skipped',
    send_at: tmpl ? sendAt : null,
    template_name: tmpl?.name ?? null,
    template_language: tmpl?.language ?? null,
    params: tmpl ? resolveParams(payload, tmpl.params, contact?.name ?? r.name, undefined, undefined, vars) : [],
    last_error: tmpl ? null : 'No abandoned-cart message chosen',
    updated_at: now,
  }
  const { error } = existing
    ? await db.from('store_carts').update(row).eq('id', existing.id)
    : await db.from('store_carts').insert(row)
  if (error) return { status: 'error', message: 'The cart could not be saved.', contactId }
  if (!tmpl) return { status: 'ok', message: 'Checkout saved. Choose an abandoned-cart message to send reminders.', contactId }
  const mins = cfg.cart_delay_minutes
  const wait = mins % 60 === 0 ? `${mins / 60} hour${mins === 60 ? '' : 's'}` : `${mins} minutes`
  return { status: 'ok', message: `Checkout saved. Reminder in ${wait} unless they order.`, contactId }
}

async function handleOrder(db: SupabaseClient, hook: HookRow, cfg: StoreConfig, r: StoreRecord, contactId: string | null, payload: unknown): Promise<ProcessResult> {
  const now = new Date().toISOString()
  const name = r.number || `#${r.externalId}`
  const { data: found } = await db
    .from('store_orders')
    .select('id, contact_id, events_sent')
    .eq('account_id', hook.account_id)
    .eq('platform', cfg.platform)
    .eq('external_id', r.externalId.slice(0, 100))
    .maybeSingle()
  const existing = found as { id: string; contact_id: string | null; events_sent: string[] } | null
  const who = contactId ?? existing?.contact_id ?? null

  const row: Record<string, unknown> = {
    account_id: hook.account_id,
    hook_id: hook.id,
    contact_id: who,
    platform: cfg.platform,
    external_id: r.externalId.slice(0, 100),
    status: r.status.slice(0, 40),
    updated_at: now,
  }
  // A fulfillment event has no number or total; keep what the order said.
  if (r.number) row.order_number = r.number.slice(0, 60)
  if (r.total) row.total = r.total.slice(0, 40)
  if (r.items) row.items = r.items.slice(0, 300)

  let orderId: string
  let sent: string[] = existing?.events_sent ?? []
  if (existing) {
    await db.from('store_orders').update(row).eq('id', existing.id)
    orderId = existing.id
  } else {
    const { data, error } = await db.from('store_orders').insert(row).select('id, events_sent').single()
    if (error || !data) {
      // Two events for a new order at once: the other one saved it.
      const { data: again } = await db
        .from('store_orders')
        .select('id, events_sent')
        .eq('account_id', hook.account_id)
        .eq('platform', cfg.platform)
        .eq('external_id', r.externalId.slice(0, 100))
        .maybeSingle()
      if (!again) return { status: 'error', message: 'The order could not be saved.', contactId: who }
      orderId = again.id
      sent = again.events_sent ?? []
    } else {
      orderId = data.id
      sent = data.events_sent ?? []
    }
  }

  // The order came from a saved checkout: that cart is recovered.
  if (r.checkoutToken) {
    const { data: carts } = await db
      .from('store_carts')
      .update({ status: 'recovered', recovered_at: now, order_id: orderId, updated_at: now })
      .eq('account_id', hook.account_id)
      .eq('checkout_ref', r.checkoutToken.slice(0, 100))
      .in('status', ['open', 'sent'])
      .select('id')
    if (carts?.[0]) await db.from('store_orders').update({ cart_id: carts[0].id }).eq('id', orderId)
  }

  const event = r.event
  if (!event) return { status: 'ok', message: `${name}: ${r.status}`, contactId: who }
  const tmpl = templateFor(cfg, event)
  if (!tmpl) return { status: 'ok', message: `${name}: ${label(event)} (no message set)`, contactId: who }
  if (sent.includes(event)) return { status: 'ok', message: `${name}: ${label(event)} message already sent`, contactId: who }
  if (event === 'order_placed') {
    if (sent.length) return { status: 'ok', message: `${name}: already past "Order placed"`, contactId: who }
    if (r.createdAt && Date.now() - Date.parse(r.createdAt) > PLACED_MAX_AGE_MS) {
      return { status: 'ok', message: `${name}: older order, no "Order placed" message`, contactId: who }
    }
  }
  if (!who) return { status: 'partial', message: `${name}: ${label(event)}, but the order has no phone number.`, contactId: null }

  // Claim the event first so two quick events can't both send it.
  const { data: won } = await db
    .from('store_orders')
    .update({ events_sent: [...sent, event] })
    .eq('id', orderId)
    .not('events_sent', 'cs', `{${event}}`)
    .select('id')
  if (!won || won.length === 0) return { status: 'ok', message: `${name}: ${label(event)} message already sent`, contactId: who }

  try {
    const { data: contact } = await db.from('contacts').select('name').eq('id', who).maybeSingle()
    const params = resolveParams(payload, tmpl.params, contact?.name ?? r.name, undefined, undefined, storeVars(r))
    await sendStoreTemplate(db, hook.account_id, who, tmpl, params)
    return { status: 'ok', message: `${name}: ${label(event)}, sent "${tmpl.name}"`, contactId: who }
  } catch (err) {
    await db.from('store_orders').update({ events_sent: sent }).eq('id', orderId)
    const why = err instanceof Error ? err.message : 'not sent'
    return { status: 'partial', message: `${name}: ${label(event)} message not sent: ${why}`.slice(0, 500), contactId: who }
  }
}
