import { describe, expect, it } from 'vitest'

import { CHAT_LANGUAGES, isChatLanguage, languageName, normalizeLanguage, parseSettings, parseTranslation, translatePrompt } from './core'

describe('chat translation', () => {
  it('lists WhatsApp languages once each, with Indian languages included', () => {
    const codes = CHAT_LANGUAGES.map((l) => l.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.length).toBeGreaterThanOrEqual(65)
    for (const c of ['hi', 'bn', 'mr', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur', 'en', 'ar']) expect(isChatLanguage(c)).toBe(true)
    expect(isChatLanguage('xx')).toBe(false)
    expect(languageName('ta')).toBe('Tamil')
  })

  it('normalizes language codes from the model', () => {
    expect(normalizeLanguage('hi')).toBe('hi')
    expect(normalizeLanguage('HI')).toBe('hi')
    expect(normalizeLanguage('pt-BR')).toBe('pt_BR')
    expect(normalizeLanguage('pt-PT')).toBe('pt_PT')
    expect(normalizeLanguage('zh')).toBe('zh_CN')
    expect(normalizeLanguage('zh-Hant')).toBe('zh_TW')
    expect(normalizeLanguage('tl')).toBe('fil')
    expect(normalizeLanguage('en-IN')).toBe('en')
    expect(normalizeLanguage('klingon')).toBeNull()
  })

  it('reads JSON replies, with or without fences, and falls back to text', () => {
    expect(parseTranslation('{"source":"hi","text":"How much is it?"}')).toEqual({ text: 'How much is it?', source: 'hi' })
    expect(parseTranslation('```json\n{"source": "ta", "text": "Hello"}\n```')).toEqual({ text: 'Hello', source: 'ta' })
    expect(parseTranslation('Just text')).toEqual({ text: 'Just text', source: null })
    expect(parseTranslation('   ')).toBeNull()
  })

  it('builds a prompt naming the target language', () => {
    expect(translatePrompt('mr')).toContain('into Marathi')
  })

  it('reads device settings safely', () => {
    expect(parseSettings(null)).toEqual({ language: 'en', auto: false })
    expect(parseSettings('{"language":"hi","auto":true}')).toEqual({ language: 'hi', auto: true })
    expect(parseSettings('{"language":"xx"}')).toEqual({ language: 'en', auto: false })
    expect(parseSettings('not json')).toEqual({ language: 'en', auto: false })
  })
})
