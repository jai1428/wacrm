import { describe, expect, it } from 'vitest'
import { dailyHeadroom } from './phone-health'

describe('dailyHeadroom', () => {
  it('has no cap when unlimited or unknown', () => {
    expect(dailyHeadroom({ kind: 'unlimited' }, 5000, 9000)).toEqual({ perDay: null, used: 5000, left: null, over: 0 })
    expect(dailyHeadroom(null, null, 10)).toEqual({ perDay: null, used: 0, left: null, over: 0 })
  })

  it('works out what is left and how many go over', () => {
    expect(dailyHeadroom({ kind: 'tier', perDay: 1000 }, 300, 500)).toEqual({ perDay: 1000, used: 300, left: 700, over: 0 })
    expect(dailyHeadroom({ kind: 'tier', perDay: 1000 }, 900, 250)).toEqual({ perDay: 1000, used: 900, left: 100, over: 150 })
  })

  it('never goes below zero', () => {
    expect(dailyHeadroom({ kind: 'tier', perDay: 250 }, 400, 10)).toEqual({ perDay: 250, used: 400, left: 0, over: 10 })
    expect(dailyHeadroom({ kind: 'tier', perDay: 250 }, -3, 0)).toEqual({ perDay: 250, used: 0, left: 250, over: 0 })
  })
})
