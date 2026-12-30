/**
 * The product's brand, in one place.
 *
 * Every screen, email, public page, help article and all 11 languages
 * take the product name, domain, support email and company from here, so
 * a rebrand starts with this file. The full checklist (logo files, theme
 * colours, Meta app, Supabase, Vercel, old-domain redirects) is in
 * docs/REBRAND.md.
 *
 * Keep the name to letters, digits, spaces and . - & (no quotes or
 * braces): it is placed inside translated messages.
 */

const DOMAIN = 'metawox.com'

export type Brand = {
  readonly name: string
  readonly company: string
  readonly domain: string
  readonly url: string
  readonly supportEmail: string
  readonly themeColor: string
  readonly logo: Readonly<Record<'light' | 'dark' | 'mark' | 'icon192' | 'icon512' | 'iconMaskable512', string>>
}

export const BRAND: Brand = {
  /** Product name shown to people. */
  name: 'Metawox',
  /** The legal company behind the product (invoices, legal pages, footer). */
  company: 'Growwlisting',
  /** Public domain, without https:// */
  domain: DOMAIN,
  /** Public site address, no trailing slash. */
  url: `https://${DOMAIN}`,
  /** Support address shown on the Privacy and Terms pages and used for push notifications. */
  supportEmail: `support@${DOMAIN}`,
  /** Brand colour for the installable app and browser bars; app colours are the 'metawox' theme in globals.css. */
  themeColor: '#0A5FD6',
  /** Replace these files in public/ (same names and sizes) to change the logo everywhere. */
  logo: {
    light: '/metawox-logo.png',
    dark: '/metawox-logo-dark.png',
    mark: '/metawox-mark.png',
    icon192: '/metawox-icon-192.png',
    icon512: '/metawox-icon-512.png',
    iconMaskable512: '/metawox-icon-maskable-512.png',
  },
}

/** The values the codebase was written with; text containing them is rewritten by brandText. */
const ORIGINAL = { name: 'Metawox', domain: 'metawox.com', supportEmail: 'support@metawox.com' }

const NAME_WORD = /(?<![A-Za-z0-9_])Metawox(?![A-Za-z0-9_])/g

type BrandWords = { name: string; domain: string; url: string; supportEmail: string }

/** Rewrites text written with the original brand into `to`. */
export function rewriteBrand(text: string, to: BrandWords): string {
  if (to.name === ORIGINAL.name && to.domain === ORIGINAL.domain && to.supportEmail === ORIGINAL.supportEmail) {
    return text
  }
  if (!/metawox/i.test(text)) return text
  return text
    .split(ORIGINAL.supportEmail).join(to.supportEmail)
    .split(`https://${ORIGINAL.domain}`).join(to.url)
    .split(ORIGINAL.domain).join(to.domain)
    .replace(NAME_WORD, to.name)
}

/**
 * Text written with the original brand (translation files, notices the
 * database wrote) shown with the current one. Unchanged while the brand
 * is still the original.
 */
export function brandText(text: string): string {
  return rewriteBrand(text, BRAND)
}

/** brandText applied to every string in a message catalogue (deep copy). */
export function brandCatalogue<T>(value: T): T {
  if (typeof value === 'string') return brandText(value) as T
  if (Array.isArray(value)) return value.map((v) => brandCatalogue(v)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = brandCatalogue(v)
    return out as T
  }
  return value
}
