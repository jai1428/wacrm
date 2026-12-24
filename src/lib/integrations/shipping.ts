/**
 * Shipping updates (roadmap #27): Shiprocket, Shipway or any courier tool
 * posts tracking events to an incoming webhook. Each shipment is kept by
 * its AWB, and a WhatsApp template goes out once per stage (shipped, out
 * for delivery, delivered, delivery failed).
 */
import { getPath, type TemplateChoice } from './inbound'

export type ShipStage = 'shipped' | 'out_for_delivery' | 'delivered' | 'failed' | 'returned'

export const SHIP_STAGES: { key: ShipStage; label: string; hint: string }[] = [
  { key: 'shipped', label: 'Shipped', hint: 'Picked up and on its way' },
  { key: 'out_for_delivery', label: 'Out for delivery', hint: 'Arriving today' },
  { key: 'delivered', label: 'Delivered', hint: 'Ask for a review or reorder' },
  { key: 'failed', label: 'Delivery failed', hint: 'Ask to reschedule' },
  { key: 'returned', label: 'Returning to you (RTO)', hint: 'Usually no message' },
]

export interface ShippingConfig {
  awb_path?: string
  order_path?: string
  /** Shiprocket's own order id, used to look up the phone number. */
  provider_order_path?: string
  status_path?: string
  courier_path?: string
  eta_path?: string
  /** Tracking page; {awb} and {order} are replaced. */
  tracking_url: string
  /** Where the phone number comes from when the request has none. */
  phone_lookup: 'none' | 'shiprocket'
  stages: { key: ShipStage; match: string[]; template: TemplateChoice | null }[]
}

export function asShipping(raw: unknown): ShippingConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const s = raw as Partial<ShippingConfig>
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  const keys = new Set(SHIP_STAGES.map((x) => x.key))
  return {
    awb_path: str(s.awb_path),
    order_path: str(s.order_path),
    provider_order_path: str(s.provider_order_path),
    status_path: str(s.status_path),
    courier_path: str(s.courier_path),
    eta_path: str(s.eta_path),
    tracking_url: typeof s.tracking_url === 'string' ? s.tracking_url.slice(0, 300) : '',
    phone_lookup: s.phone_lookup === 'shiprocket' ? 'shiprocket' : 'none',
    stages: Array.isArray(s.stages)
      ? s.stages
          .filter((x) => x && keys.has(x.key))
          .map((x) => ({
            key: x.key,
            match: Array.isArray(x.match) ? x.match.filter((m): m is string => typeof m === 'string' && m.trim() !== '') : [],
            template: x.template && typeof x.template.name === 'string' ? x.template : null,
          }))
      : [],
  }
}

export interface ResolvedShipment {
  awb: string
  order: string
  providerOrder: string
  status: string
  courier: string
  eta: string
  stage: ShipStage | null
  link: string
  problem: string | null
}

const norm = (v: string) => v.trim().toUpperCase().replace(/[\s_-]+/g, ' ')

/** Which stage a courier status belongs to, if any. */
export function stageFor(status: string, stages: ShippingConfig['stages']): ShipStage | null {
  const s = norm(status)
  if (!s) return null
  for (const st of stages) if (st.match.some((m) => norm(m) === s)) return st.key
  return null
}

export function trackingLink(pattern: string, awb: string, order: string): string {
  if (!pattern.trim() || (!awb && pattern.includes('{awb}'))) return ''
  const url = pattern.replace(/\{awb\}/g, encodeURIComponent(awb)).replace(/\{order\}/g, encodeURIComponent(order))
  return /^https?:\/\//i.test(url) ? url : ''
}

/** Reads one tracking event. */
export function resolveShipment(payload: unknown, cfg: ShippingConfig): ResolvedShipment {
  const awb = getPath(payload, cfg.awb_path).slice(0, 100)
  const order = getPath(payload, cfg.order_path).slice(0, 100)
  const status = getPath(payload, cfg.status_path).slice(0, 100)
  let problem: string | null = null
  if (!cfg.status_path) problem = 'Choose which field holds the shipment status.'
  else if (!awb && !order) problem = 'No AWB or order number in this update.'
  else if (!status) problem = 'No status in this update.'
  return {
    awb,
    order,
    providerOrder: getPath(payload, cfg.provider_order_path).slice(0, 100),
    status,
    courier: getPath(payload, cfg.courier_path).slice(0, 100),
    eta: getPath(payload, cfg.eta_path).slice(0, 60),
    stage: stageFor(status, cfg.stages),
    link: trackingLink(cfg.tracking_url, awb, order),
    problem,
  }
}

/** Template variables for shipping, as ParamSource kinds understood by resolveParams. */
export const SHIP_PARAM_KINDS = [
  { kind: 'ship_order', label: 'Order number' },
  { kind: 'ship_awb', label: 'AWB / tracking number' },
  { kind: 'ship_courier', label: 'Courier' },
  { kind: 'ship_status', label: 'Status' },
  { kind: 'ship_eta', label: 'Expected delivery' },
  { kind: 'ship_link', label: 'Tracking link' },
] as const

export type ShipParamKind = (typeof SHIP_PARAM_KINDS)[number]['kind']


/** Shiprocket's tracking webhook (Settings → API → Webhooks). It has no phone number. */
export const SHIPROCKET_PRESET: ShippingConfig = {
  awb_path: 'awb',
  order_path: 'order_id',
  provider_order_path: 'sr_order_id',
  status_path: 'current_status',
  courier_path: 'courier_name',
  eta_path: 'etd',
  tracking_url: 'https://shiprocket.co/tracking/{awb}',
  phone_lookup: 'shiprocket',
  stages: [
    { key: 'shipped', match: ['PICKED UP', 'SHIPPED', 'IN TRANSIT'], template: null },
    { key: 'out_for_delivery', match: ['OUT FOR DELIVERY'], template: null },
    { key: 'delivered', match: ['DELIVERED'], template: null },
    { key: 'failed', match: ['UNDELIVERED', 'FAILED DELIVERY', 'CUSTOMER NOT AVAILABLE'], template: null },
    { key: 'returned', match: ['RTO INITIATED', 'RTO IN TRANSIT', 'RTO DELIVERED'], template: null },
  ],
}

/** A starting point for Shipway and other tools; fields are matched by hand. */
export const GENERIC_SHIPPING: ShippingConfig = {
  tracking_url: '',
  phone_lookup: 'none',
  stages: SHIPROCKET_PRESET.stages.map((s) => ({ ...s })),
}
