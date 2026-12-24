/**
 * App languages. English is the source; each person picks their own
 * language (saved in a cookie), falling back to the build-time default.
 */
export const APP_LOCALES = ['en', 'hi', 'pt', 'es', 'ko'] as const
export type AppLocale = (typeof APP_LOCALES)[number]

export const LOCALE_COOKIE = 'metawox-locale'

export const LOCALE_NAMES: Record<AppLocale, { name: string; native: string }> = {
  en: { name: 'English', native: 'English' },
  hi: { name: 'Hindi', native: 'हिन्दी' },
  pt: { name: 'Portuguese', native: 'Português' },
  es: { name: 'Spanish', native: 'Español' },
  ko: { name: 'Korean', native: '한국어' },
}

export function isAppLocale(v: unknown): v is AppLocale {
  return typeof v === 'string' && (APP_LOCALES as readonly string[]).includes(v)
}

/** The person's choice, else the deployment default, else English. */
export function resolveLocale(cookieValue: string | undefined, envDefault: string | undefined): AppLocale {
  if (isAppLocale(cookieValue)) return cookieValue
  if (isAppLocale(envDefault)) return envDefault
  return 'en'
}
