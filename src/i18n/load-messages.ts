import { brandCatalogue } from '@/lib/brand'

import type { AppLocale } from './locales'

type Catalogue = Record<string, unknown>
type Parts = Record<string, unknown>[]

function merge(target: Catalogue, source: Catalogue): Catalogue {
  for (const [k, v] of Object.entries(source)) {
    const cur = target[k]
    if (v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object' && !Array.isArray(cur)) {
      merge(cur as Catalogue, v as Catalogue)
    } else {
      target[k] = v
    }
  }
  return target
}

/** Deep-merges catalogue parts into one; later parts win. */
export function mergeParts(parts: Parts): Catalogue {
  return parts.reduce<Catalogue>((acc, p) => merge(acc, structuredClone(p) as Catalogue), {})
}

/** English: the original catalogue plus text moved out of newer screens. */
export async function englishParts(): Promise<Parts> {
  const [base, extra, extra2, extraX, extra3, extra4] = await Promise.all([
    import('../../messages/en.json'),
    import('../../messages/extra/en.json'),
    import('../../messages/extra/en-2.json'),
    import('../../messages/extra/en-x.json'),
    import('../../messages/extra/en-3.json'),
    import('../../messages/extra/en-4.json'),
  ])
  return [base.default, extra.default, extra2.default, extraX.default, extra3.default, extra4.default]
}

/**
 * Catalogues kept as several files (messages/<code>/*.json, listed in
 * messages/<code>/index.ts). Each import is spelled out so the bundler
 * can find it.
 */
const SPLIT: Partial<Record<AppLocale, () => Promise<Parts>>> = {
  hi: async () => (await import('../../messages/hi/index')).PARTS,
  bn: async () => (await import('../../messages/bn/index')).PARTS,
  mr: async () => (await import('../../messages/mr/index')).PARTS,
  ta: async () => (await import('../../messages/ta/index')).PARTS,
  te: async () => (await import('../../messages/te/index')).PARTS,
  gu: async () => (await import('../../messages/gu/index')).PARTS,
  kn: async () => (await import('../../messages/kn/index')).PARTS,
  ml: async () => (await import('../../messages/ml/index')).PARTS,
  pa: async () => (await import('../../messages/pa/index')).PARTS,
  ur: async () => (await import('../../messages/ur/index')).PARTS,
}

/**
 * The message catalogue for a language. English sits underneath every
 * other language, so a string not translated yet shows in English
 * instead of as a raw key.
 */
export async function loadMessages(locale: AppLocale): Promise<Catalogue> {
  const en = await englishParts()
  if (locale === 'en') return brandCatalogue(mergeParts(en))
  const split = SPLIT[locale]
  const own: Parts = split
    ? await split()
    : [(await import(`../../messages/${locale}.json`)).default as Catalogue]
  return brandCatalogue(mergeParts([...en, ...own]))
}
