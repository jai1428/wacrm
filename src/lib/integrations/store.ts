/**
 * Store connections (roadmap #26): Shopify (Settings → Notifications →
 * Webhooks) and WooCommerce (Settings → Advanced → Webhooks) post order
 * and checkout events to an incoming webhook. Each event can send a
 * WhatsApp template; abandoned checkouts get a recovery message later.
 */
import type { TemplateChoice } from './inbound'

export type StorePlatform = 'shopify' | 'woocommerce'
export type StoreEvent = 'order_placed' | 'order_shipped' | 'order_cancelled' | 'cart_abandoned'

export const STORE_EVENTS: { key: StoreEvent; label: string; hint: string; platforms: StorePlatform[] }[] = [
  { key: 'order_placed', label: 'Order placed', hint: 'Thank them and confirm the order', platforms: ['shopify', 'woocommerce'] },
  { key: 'order_shipped', label: 'Order shipped', hint: 'Share the tracking link', platforms: ['shopify', 'woocommerce'] },
  { key: 'order_cancelled', label: 'Order cancelled', hint: 'Confirm the cancellation', platforms: ['shopify', 'woocommerce'] },
  { key: 'cart_abandoned', label: 'Abandoned cart', hint: 'Bring them back to checkout', platforms: ['shopify'] },
]

export interface StoreConfig {
  platform: StorePlatform
  events: { key: StoreEvent; template: TemplateChoice | null }[]
  /** Minutes to wait before an abandoned-cart message. */
  cart_delay_minutes: number
}

export const CART_DELAYS = [30, 60, 180, 720, 1440] as const

export function asStore(raw: unknown): StoreConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const s = raw as Partial<StoreConfig>
  if (s.platform !== 'shopify' && s.platform !== 'woocommerce') return undefined
  const keys = new Set(STORE_EVENTS.map((e) => e.key))
  const delay = Number(s.cart_delay_minutes)
  return {
    platform: s.platform,
    events: Array.isArray(s.events)
      ? s.events
          .filter((e) => e && keys.has(e.key))
          .map((e) => ({ key: e.key, template: e.template && typeof e.template.name === 'string' ? e.template : null }))
      : [],
    cart_delay_minutes: Number.isFinite(delay) && delay >= 15 && delay <= 2880 ? delay : 60,
  }
}

export function newStoreConfig(platform: StorePlatform): StoreConfig {
  return { platform, events: STORE_EVENTS.filter((e) => e.platforms.includes(platform)).map((e) => ({ key: e.key, template: null })), cart_delay_minutes: 60 }
}

/** Template variables a store event can fill (ParamSource kind "var"). */
export const STORE_VARS = [
  { key: 'order_number', label: 'Order number' },
  { key: 'order_total', label: 'Order total' },
  { key: 'order_items', label: 'Items' },
  { key: 'order_link', label: 'Order status link' },
  { key: 'tracking_number', label: 'Tracking number' },
  { key: 'tracking_link', label: 'Tracking link' },
  { key: 'courier', label: 'Courier' },
  { key: 'cart_link', label: 'Checkout link (abandoned cart)' },
] as const

export interface StoreRecord {
  kind: 'order' | 'checkout'
  externalId: string
  number: string
  phone: string
  name: string
  email: string
  total: string
  currency: string
  items: string
  orderLink: string
  trackingNumber: string
  trackingLink: string
  courier: string
  cartLink: string
  /** Shopify checkout token, to mark the cart recovered when it becomes an order. */
  checkoutToken: string
  completed: boolean
  /** What this event means, if anything to message. */
  event: StoreEvent | null
  status: string
  /** When the order or checkout was created (ISO), if the store said. */
  createdAt: string
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const httpUrl = (v: string) => (/^https?:\/\//i.test(v) ? v.slice(0, 1000) : '')
const isoOf = (v: unknown): string => {
  const t = Date.parse(str(v))
  return Number.isNaN(t) ? '' : new Date(t).toISOString()
}

function money(total: string, currency: string): string {
  const n = Number(total)
  if (!Number.isFinite(n)) return total
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n)
  } catch {
    return `${currency} ${total}`.trim()
  }
}

function itemsOf(lines: unknown, nameKey: 'title' | 'name'): string {
  if (!Array.isArray(lines)) return ''
  const parts = lines.slice(0, 5).map((l) => {
    const o = obj(l)
    const q = Number(o.quantity) || 1
    const n = str(o[nameKey]) || str(o.name) || str(o.title)
    return q > 1 ? `${n} x${q}` : n
  })
  const more = lines.length > 5 ? ` and ${lines.length - 5} more` : ''
  return (parts.filter(Boolean).join(', ') + more).slice(0, 300)
}

function fullName(first: unknown, last: unknown): string {
  return [str(first), str(last)].filter(Boolean).join(' ').slice(0, 120)
}

/**
 * Reads a Shopify order or checkout. `topic` is the X-Shopify-Topic header,
 * `shop` the X-Shopify-Shop-Domain header. Shopify may leave the recovery
 * link out of checkout events, so the store's cart page stands in for it.
 */
export function readShopify(payload: unknown, topic: string, shop = ''): StoreRecord | null {
  const p = obj(payload)
  const cust = obj(p.customer)
  const ship = obj(p.shipping_address)
  const bill = obj(p.billing_address)
  const isCheckout = topic.startsWith('checkouts/') || (!!p.abandoned_checkout_url && !p.order_number)
  const phone = str(p.phone) || str(ship.phone) || str(cust.phone) || str(bill.phone)
  const name = fullName(cust.first_name, cust.last_name) || str(ship.name) || str(bill.name)
  const currency = str(p.currency) || str(p.presentment_currency) || 'INR'
  const total = str(p.total_price)
  const id = str(p.id) || str(p.token)
  if (!id) return null

  if (isCheckout) {
    const completed = !!p.completed_at
    return {
      kind: 'checkout',
      externalId: str(p.token) || id,
      number: '',
      phone,
      name,
      email: str(p.email),
      total: money(total, currency),
      currency,
      items: itemsOf(p.line_items, 'title'),
      orderLink: '',
      trackingNumber: '',
      trackingLink: '',
      courier: '',
      cartLink: httpUrl(str(p.abandoned_checkout_url)) || (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(shop) ? `https://${shop}/cart` : ''),
      checkoutToken: str(p.token),
      completed,
      event: completed ? null : 'cart_abandoned',
      status: completed ? 'completed' : 'open',
      createdAt: isoOf(p.created_at),
    }
  }

  const fulfillments = Array.isArray(p.fulfillments) ? p.fulfillments.map(obj) : []
  const f = fulfillments[fulfillments.length - 1] ?? {}
  // A fulfillment event carries the fulfillment itself, with order_id.
  const isFulfillmentPayload = topic.startsWith('fulfillments/') || (!!p.order_id && !p.order_number && !p.total_price)
  const tracking = isFulfillmentPayload ? p : f
  let event: StoreEvent | null = null
  if (topic === 'orders/cancelled' || p.cancelled_at) event = 'order_cancelled'
  else if (topic === 'orders/fulfilled' || topic.startsWith('fulfillments/') || str(p.fulfillment_status) === 'fulfilled' || fulfillments.length > 0) event = 'order_shipped'
  else if (topic === 'orders/create' || topic === 'orders/paid' || !topic) event = 'order_placed'

  return {
    kind: 'order',
    externalId: isFulfillmentPayload ? str(p.order_id) || id : id,
    number: str(p.name) || (str(p.order_number) ? `#${str(p.order_number)}` : ''),
    phone,
    name,
    email: str(p.email) || str(p.contact_email),
    total: total ? money(total, currency) : '',
    currency,
    items: itemsOf(p.line_items, 'title'),
    orderLink: httpUrl(str(p.order_status_url)),
    trackingNumber: str(tracking.tracking_number) || str((Array.isArray(tracking.tracking_numbers) ? tracking.tracking_numbers : [])[0]),
    trackingLink: httpUrl(str(tracking.tracking_url) || str((Array.isArray(tracking.tracking_urls) ? tracking.tracking_urls : [])[0])),
    courier: str(tracking.tracking_company),
    cartLink: '',
    checkoutToken: str(p.checkout_token),
    completed: true,
    event,
    status: event === 'order_cancelled' ? 'cancelled' : event === 'order_shipped' ? 'shipped' : 'placed',
    createdAt: isoOf(p.created_at),
  }
}

/** Reads a WooCommerce order (topic: X-WC-Webhook-Topic, e.g. order.created). */
export function readWoo(payload: unknown, topic: string): StoreRecord | null {
  const p = obj(payload)
  const bill = obj(p.billing)
  const ship = obj(p.shipping)
  const id = str(p.id)
  if (!id || !('status' in p)) return null
  const status = str(p.status).toLowerCase()
  const currency = str(p.currency) || 'INR'
  let event: StoreEvent | null = null
  if (status === 'cancelled') event = 'order_cancelled'
  else if (status === 'completed') event = 'order_shipped'
  else if (['processing', 'on-hold'].includes(status) || (topic === 'order.created' && status !== 'failed' && status !== 'pending')) event = 'order_placed'
  // Tracking from the common "Shipment Tracking" plugin, if present.
  const meta = Array.isArray(p.meta_data) ? p.meta_data.map(obj) : []
  const st = meta.find((m) => str(m.key) === '_wc_shipment_tracking_items')
  const t = obj(Array.isArray(st?.value) ? st?.value[0] : undefined)
  return {
    kind: 'order',
    externalId: id,
    number: str(p.number) ? `#${str(p.number)}` : `#${id}`,
    phone: str(bill.phone) || str(ship.phone),
    name: fullName(bill.first_name, bill.last_name) || fullName(ship.first_name, ship.last_name),
    email: str(bill.email),
    total: str(p.total) ? money(str(p.total), currency) : '',
    currency,
    items: itemsOf(p.line_items, 'name'),
    orderLink: '',
    trackingNumber: str(t.tracking_number),
    trackingLink: httpUrl(str(t.custom_tracking_link)),
    courier: str(t.tracking_provider) || str(t.custom_tracking_provider),
    cartLink: '',
    checkoutToken: '',
    completed: true,
    event,
    status: status || 'unknown',
    createdAt: isoOf(str(p.date_created_gmt) ? `${str(p.date_created_gmt)}Z` : p.date_created),
  }
}

export interface StoreHeaders {
  topic: string
  shop: string
}

export function readStore(platform: StorePlatform, payload: unknown, h: StoreHeaders): StoreRecord | null {
  return platform === 'shopify' ? readShopify(payload, h.topic, h.shop) : readWoo(payload, h.topic)
}

/** Request headers stores send that say what an event is. */
export function storeHeaders(headers: Headers): StoreHeaders {
  return {
    topic: (headers.get('x-shopify-topic') ?? headers.get('x-wc-webhook-topic') ?? '').trim().toLowerCase().slice(0, 60),
    shop: (headers.get('x-shopify-shop-domain') ?? '').trim().toLowerCase().slice(0, 120),
  }
}

/** Values for the template variables. */
export function storeVars(r: StoreRecord): Record<string, string> {
  return {
    order_number: r.number,
    order_total: r.total,
    order_items: r.items,
    order_link: r.orderLink,
    tracking_number: r.trackingNumber,
    tracking_link: r.trackingLink,
    courier: r.courier,
    cart_link: r.cartLink,
  }
}
