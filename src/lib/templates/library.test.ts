import { describe, expect, it } from 'vitest'
import { validateTemplatePayload } from '@/lib/whatsapp/template-validators'
import { INDUSTRIES, TEMPLATE_LIBRARY } from './library'

describe('template library', () => {
  it('has unique ids and names', () => {
    const ids = TEMPLATE_LIBRARY.map((t) => t.id)
    const names = TEMPLATE_LIBRARY.map((t) => t.name)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
  })

  it('covers every industry', () => {
    for (const industry of INDUSTRIES) {
      expect(TEMPLATE_LIBRARY.some((t) => t.industry === industry)).toBe(true)
    }
  })

  it.each(TEMPLATE_LIBRARY.map((t) => [t.id, t] as const))('%s passes the Meta template checks', (_id, t) => {
    const result = validateTemplatePayload({
      name: t.name,
      category: t.category,
      language: t.language,
      header_type: t.header_text ? 'text' : undefined,
      header_content: t.header_text,
      body_text: t.body_text,
      footer_text: t.footer_text,
      buttons: t.buttons,
      sample_values: { body: t.body_samples },
    })
    expect(result.bodyVarCount).toBe(t.body_samples.length)
  })

  it('keeps variables off the start and end of the body, and apart', () => {
    for (const t of TEMPLATE_LIBRARY) {
      const body = t.body_text.trim()
      expect(body.startsWith('{{'), t.id).toBe(false)
      expect(/\{\{\d+\}\}[.!?]?$/.test(body), t.id).toBe(false)
      expect(/\}\}\s*\{\{/.test(body), t.id).toBe(false)
    }
  })

  it('marketing templates tell people how to stop messages', () => {
    for (const t of TEMPLATE_LIBRARY.filter((x) => x.category === 'Marketing')) {
      expect(t.footer_text ?? '', t.id).toMatch(/STOP/)
    }
  })
})
