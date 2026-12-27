import { describe, expect, it } from 'vitest'

import { metricValue } from './social'

describe('metricValue', () => {
  it('reads values[0] or total_value, and null when missing', () => {
    const body = {
      data: [
        { name: 'reach', values: [{ value: 120 }] },
        { name: 'views', total_value: { value: 450 } },
      ],
    }
    expect(metricValue(body, 'reach')).toBe(120)
    expect(metricValue(body, 'views')).toBe(450)
    expect(metricValue(body, 'saved')).toBeNull()
    expect(metricValue(null, 'reach')).toBeNull()
  })
})
