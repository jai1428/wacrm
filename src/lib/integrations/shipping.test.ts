import { describe, expect, it } from 'vitest'

import { resolveParams } from './inbound'
import { asShipping, resolveShipment, SHIPROCKET_PRESET, stageFor, trackingLink } from './shipping'

// Shiprocket's sample tracking event (Settings → API → Webhooks).
const event = {
  awb: '19041424751540',
  courier_name: 'Delhivery Surface',
  current_status: 'OUT FOR DELIVERY',
  current_status_id: 17,
  shipment_status: 'OUT FOR DELIVERY',
  current_timestamp: '23 05 2023 11:43:52',
  order_id: '1373900_150876814',
  sr_order_id: 348456385,
  etd: '23 May 2023',
}

describe('shipping', () => {
  it('reads a Shiprocket event with the preset', () => {
    expect(resolveShipment(event, SHIPROCKET_PRESET)).toEqual({
      awb: '19041424751540',
      order: '1373900_150876814',
      providerOrder: '348456385',
      status: 'OUT FOR DELIVERY',
      courier: 'Delhivery Surface',
      eta: '23 May 2023',
      stage: 'out_for_delivery',
      link: 'https://shiprocket.co/tracking/19041424751540',
      problem: null,
    })
  })

  it('matches statuses loosely and leaves unknown ones alone', () => {
    const st = SHIPROCKET_PRESET.stages
    expect(stageFor('in_transit', st)).toBe('shipped')
    expect(stageFor(' Delivered ', st)).toBe('delivered')
    expect(stageFor('rto-initiated', st)).toBe('returned')
    expect(stageFor('PICKUP SCHEDULED', st)).toBeNull()
    expect(stageFor('', st)).toBeNull()
  })

  it('explains missing data', () => {
    expect(resolveShipment({ current_status: 'DELIVERED' }, SHIPROCKET_PRESET).problem).toBe('No AWB or order number in this update.')
    expect(resolveShipment({ awb: '1' }, SHIPROCKET_PRESET).problem).toBe('No status in this update.')
    expect(resolveShipment(event, { ...SHIPROCKET_PRESET, status_path: undefined }).problem).toBe('Choose which field holds the shipment status.')
  })

  it('builds tracking links only when they make sense', () => {
    expect(trackingLink('https://track.example/{awb}?o={order}', 'A 1', '#9')).toBe('https://track.example/A%201?o=%239')
    expect(trackingLink('https://track.example/{awb}', '', '9')).toBe('')
    expect(trackingLink('javascript:{awb}', '1', '')).toBe('')
    expect(trackingLink('', '1', '')).toBe('')
  })

  it('cleans stored settings', () => {
    const s = asShipping({ phone_lookup: 'x', stages: [{ key: 'nope', match: [] }, { key: 'delivered', match: ['DELIVERED', ''], template: null }] })
    expect(s).toMatchObject({ phone_lookup: 'none', tracking_url: '', stages: [{ key: 'delivered', match: ['DELIVERED'], template: null }] })
    expect(asShipping(null)).toBeUndefined()
  })

  it('fills shipping variables', () => {
    const r = resolveShipment(event, SHIPROCKET_PRESET)
    expect(
      resolveParams(event, [{ kind: 'ship_order' }, { kind: 'ship_status' }, { kind: 'ship_courier' }, { kind: 'ship_link' }, { kind: 'ship_eta' }], '', undefined, r),
    ).toEqual(['1373900_150876814', 'Out for delivery', 'Delhivery Surface', 'https://shiprocket.co/tracking/19041424751540', '23 May 2023'])
  })
})
