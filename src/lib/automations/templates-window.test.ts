import { describe, expect, it } from 'vitest'
import { AUTOMATION_TEMPLATES } from './templates'

const HOUR = 60 * 60 * 1000
const ms = (amount: number, unit: string) =>
  amount * (unit === 'days' ? 24 * HOUR : unit === 'hours' ? HOUR : 60 * 1000)

describe('starter automations respect the 24-hour window', () => {
  it.each(Object.values(AUTOMATION_TEMPLATES).map((t) => [t.slug, t] as const))(
    '%s sends only templates once 24 hours may have passed',
    (_slug, t) => {
      let waited = 0
      for (const step of t.steps.filter((s) => s.parent_index == null)) {
        if (step.step_type === 'wait') {
          const cfg = step.step_config as { amount: number; unit: string }
          waited += ms(cfg.amount, cfg.unit)
        } else if (['send_message', 'send_buttons', 'send_list'].includes(step.step_type)) {
          expect(waited, `${t.slug}: free-form message after ${waited / HOUR}h`).toBeLessThan(24 * HOUR)
        }
      }
    },
  )

  it('sequences stop when the contact replies', () => {
    for (const slug of ['lead_followup_sequence', 'cart_recovery_sequence', 'follow_up_reminder'] as const) {
      expect(AUTOMATION_TEMPLATES[slug].stop_on_reply, slug).toBe(true)
    }
  })
})
