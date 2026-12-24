import type { AppLocale } from './locales'

type Catalogue = Record<string, unknown>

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

/** Deep-merges catalogue parts into one. */
export function mergeParts(parts: Record<string, unknown>[]): Catalogue {
  return parts.reduce<Catalogue>((acc, p) => merge(acc, structuredClone(p) as Catalogue), {})
}

/**
 * The message catalogue for a language. Hindi is kept in several files
 * (messages/hi/*.json) so each stays small; they are merged here.
 */
export async function loadMessages(locale: AppLocale): Promise<Catalogue> {
  if (locale === 'hi') {
    const { HI_PARTS } = await import('../../messages/hi/index')
    return mergeParts(HI_PARTS)
  }
  return (await import(`../../messages/${locale}.json`)).default as Catalogue
}
