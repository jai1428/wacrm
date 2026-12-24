import { describe, expect, it } from 'vitest'

import { resolveParams } from './inbound'
import { asStore, newStoreConfig, readShopify, readStore, readWoo, storeHeaders, storeVars } from './store'

// Trimmed Shopify orders/create payload.
const shopifyOrder = {
  id: 820982911946154500,
  name: '#1001',
  order_number: 1001,
  email: 'asha@example.com',
  phone: null,
  created_at: '2026-12-24T10:00:00+05:30',
  currency: 'INR',
  total_price: '1499.00',
  checkout_token: 'abc123',
  order_status_url: 'https://shop.example.com/orders/xyz/authenticate?key=1',
  customer: { first_name: 'Asha', last_name: 'Rao', phone: null },
  shipping_address: { phone: '+91 98765 43210', name: 'Asha Rao' },
  line_items: [
    { title: 'Kurta', quantity: 2 },
    { title: 'Dupatta', quantity: 1 },
  ],
  fulfillments: [],
}

describe('store: Shopify', () => {
  it('reads a new order', () => {
    const r = readShopify(shopifyOrder, 'orders/create')!
    expect(r.kind).toBe('order')
    expect(r.event).toBe('order_placed')
    expect(r.number).toBe('#1001')
    expect(r.phone).toBe('+91 98765 43210')
    expect(r.name).toBe('Asha Rao')
    expect(r.items).toBe('Kurta x2, Dupatta')
    expect(r.total).toMatch(/1,499/)
    expect(r.checkoutToken).toBe('abc123')
    expect(r.createdAt).toBe('2026-12-24T04:30:00.000Z')
  })

  it('reads a fulfilled order with tracking', () => {
    const r = readShopify(
      { ...shopifyOrder, fulfillment_status: 'fulfilled', fulfillments: [{ tracking_number: 'AWB1', tracking_company: 'Delhivery', tracking_url: 'https://t.example/AWB1' }] },
      'orders/fulfilled',
    )!
    expect(r.event).toBe('order_shipped')
    expect(r.trackingNumber).toBe('AWB1')
    expect(r.courier).toBe('Delhivery')
    expect(r.trackingLink).toBe('https://t.example/AWB1')
  })

  it('reads a cancellation', () => {
    expect(readShopify({ ...shopifyOrder, cancelled_at: '2026-12-24T12:00:00Z' }, 'orders/cancelled')!.event).toBe('order_cancelled')
  })

  it('reads an open checkout and falls back to the cart page', () => {
    const r = readShopify({ id: 1, token: 'tok9', phone: '9876543210', line_items: [{ title: 'Kurta', quantity: 1 }], total_price: '999' }, 'checkouts/create', 'shop.example.com')!
    expect(r.kind).toBe('checkout')
    expect(r.event).toBe('cart_abandoned')
    expect(r.externalId).toBe('tok9')
    expect(r.cartLink).toBe('https://shop.example.com/cart')
  })

  it('keeps the recovery link when Shopify sends it, and sees completed checkouts', () => {
    const r = readShopify({ id: 1, token: 't', abandoned_checkout_url: 'https://shop.example.com/r/t', completed_at: '2026-12-24T10:00:00Z' }, 'checkouts/update')!
    expect(r.cartLink).toBe('https://shop.example.com/r/t')
    expect(r.completed).toBe(true)
    expect(r.event).toBeNull()
  })
})

describe('store: WooCommerce', () => {
  const order = {
    id: 727,
    number: '727',
    status: 'processing',
    currency: 'INR',
    total: '2400.00',
    date_created_gmt: '2026-12-24T05:00:00',
    billing: { first_name: 'Ravi', last_name: 'K', phone: '09876543210', email: 'ravi@example.com' },
    shipping: {},
    line_items: [{ name: 'Mug', quantity: 3 }],
    meta_data: [],
  }

  it('reads a processing order as placed', () => {
    const r = readWoo(order, 'order.created')!
    expect(r.event).toBe('order_placed')
    expect(r.number).toBe('#727')
    expect(r.phone).toBe('09876543210')
    expect(r.name).toBe('Ravi K')
    expect(r.items).toBe('Mug x3')
    expect(r.createdAt).toBe('2026-12-24T05:00:00.000Z')
  })

  it('maps completed and cancelled, and ignores pending', () => {
    expect(readWoo({ ...order, status: 'completed' }, 'order.updated')!.event).toBe('order_shipped')
    expect(readWoo({ ...order, status: 'cancelled' }, 'order.updated')!.event).toBe('order_cancelled')
    expect(readWoo({ ...order, status: 'pending' }, 'order.created')!.event).toBeNull()
  })

  it('treats the setup ping as no order', () => {
    expect(readWoo({ webhook_id: '12' }, '')).toBeNull()
  })
})

describe('store: config and variables', () => {
  it('cleans saved settings', () => {
    expect(asStore({ platform: 'magento' })).toBeUndefined()
    const c = asStore({ platform: 'shopify', events: [{ key: 'nope' }, { key: 'order_placed', template: null }], cart_delay_minutes: 5 })!
    expect(c.events).toEqual([{ key: 'order_placed', template: null }])
    expect(c.cart_delay_minutes).toBe(60)
    expect(newStoreConfig('woocommerce').events.map((e) => e.key)).not.toContain('cart_abandoned')
  })

  it('fills template variables from the order', () => {
    const r = readStore('shopify', shopifyOrder, { topic: 'orders/create', shop: '' })!
    const params = resolveParams({}, [{ kind: 'name' }, { kind: 'store', key: 'order_number' }, { kind: 'store', key: 'tracking_link' }], r.name, undefined, undefined, storeVars(r))
    expect(params).toEqual(['Asha', '#1001', '-'])
  })

  it('reads the event headers', () => {
    const h = new Headers({ 'X-Shopify-Topic': 'orders/create', 'X-Shopify-Shop-Domain': 'Shop.example.com' })
    expect(storeHeaders(h)).toEqual({ topic: 'orders/create', shop: 'shop.example.com' })
    expect(storeHeaders(new Headers({ 'X-WC-Webhook-Topic': 'order.updated' })).topic).toBe('order.updated')
  })
})
