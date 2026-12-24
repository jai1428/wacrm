/**
 * App languages. English is the source; each person picks their own
 * language (saved in a cookie), falling back to the build-time default.
 * A language is listed here only once its catalogue exists.
 */
export const APP_LOCALES = ['en', 'hi', 'bn', 'mr', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur', 'pt', 'es', 'ko'] as const
export type AppLocale = (typeof APP_LOCALES)[number]

/** Catalogues kept as several files in messages/<code>/ (see load-messages.ts). */
export const SPLIT_LOCALES: readonly AppLocale[] = ['hi', 'bn', 'mr', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur']

export const LOCALE_COOKIE = 'metawox-locale'

export const LOCALE_NAMES: Record<string, { name: string; native: string }> = {
  en: { name: 'English', native: 'English' },
  hi: { name: 'Hindi', native: 'हिन्दी' },
  bn: { name: 'Bengali', native: 'বাংলা' },
  mr: { name: 'Marathi', native: 'मराठी' },
  ta: { name: 'Tamil', native: 'தமிழ்' },
  te: { name: 'Telugu', native: 'తెలుగు' },
  gu: { name: 'Gujarati', native: 'ગુજરાતી' },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ' },
  ml: { name: 'Malayalam', native: 'മലയാളം' },
  pa: { name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  ur: { name: 'Urdu', native: 'اردو' },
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
