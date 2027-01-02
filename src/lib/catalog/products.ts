/**
 * Product catalog (roadmap #81). Pure functions, no I/O: the product
 * shape, checking what people type or import, prices in words, the text
 * sent with a product on WhatsApp, and reading spreadsheet columns.
 *
 * Works for any business: goods or services, one price, a range, or
 * "price on request" (common for B2B), with a unit and minimum order.
 */

export const PRICE_TYPES = ['fixed', 'range', 'on_request'] as const
export type PriceType = (typeof PRICE_TYPES)[number]

export interface Spec {
  label: string
  value: string
}

export interface Product {
  id: string
  name: string
  sku: string | null
  category: string | null
  description: string | null
  priceType: PriceType
  price: number | null
  priceMax: number | null
  currency: string
  unit: string | null
  minOrder: number | null
  taxRate: number | null
  taxCode: string | null
  specs: Spec[]
  images: string[]
  brochureUrl: string | null
  brochureName: string | null
  link: string | null
  stock: number | null
  active: boolean
  source: string
  updatedAt: string
}

export const LIMITS = {
  name: 200,
  sku: 64,
  category: 80,
  description: 2000,
  unit: 30,
  taxCode: 20,
  specs: 30,
  specLabel: 60,
  specValue: 200,
  images: 8,
  link: 1000,
  brochureName: 120,
} as const

/** Most rows one import may bring in. */
export const MAX_IMPORT_ROWS = 2000

const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Reads a products row from the database. */
export function parseProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null
  const priceType = (PRICE_TYPES as readonly string[]).includes(String(r.price_type)) ? (r.price_type as PriceType) : 'fixed'
  return {
    id: r.id,
    name: r.name,
    sku: str(r.sku),
    category: str(r.category),
    description: str(r.description),
    priceType,
    price: num(r.price),
    priceMax: num(r.price_max),
    currency: typeof r.currency === 'string' ? r.currency : 'INR',
    unit: str(r.unit),
    minOrder: num(r.min_order),
    taxRate: num(r.tax_rate),
    taxCode: str(r.tax_code),
    specs: Array.isArray(r.specs)
      ? (r.specs as unknown[])
          .filter((s): s is Spec => !!s && typeof s === 'object' && typeof (s as Spec).label === 'string' && typeof (s as Spec).value === 'string')
          .map((s) => ({ label: s.label, value: s.value }))
      : [],
    images: Array.isArray(r.images) ? (r.images as unknown[]).filter((u): u is string => typeof u === 'string' && !!u) : [],
    brochureUrl: str(r.brochure_url),
    brochureName: str(r.brochure_name),
    link: str(r.link),
    stock: num(r.stock),
    active: r.active !== false,
    source: typeof r.source === 'string' ? r.source : 'manual',
    updatedAt: String(r.updated_at ?? ''),
  }
}

export const PRODUCT_COLUMNS =
  'id, name, sku, category, description, price_type, price, price_max, currency, unit, min_order, tax_rate, tax_code, specs, images, brochure_url, brochure_name, link, stock, active, source, updated_at'

// ------------------------------------------------------------
// Checking input
// ------------------------------------------------------------

export type ProductError =
  | 'nameRequired'
  | 'nameTooLong'
  | 'priceRequired'
  | 'priceInvalid'
  | 'rangeInvalid'
  | 'currencyInvalid'
  | 'minOrderInvalid'
  | 'taxRateInvalid'
  | 'stockInvalid'
  | 'linkInvalid'
  | 'mediaInvalid'
  | 'tooLong'

/** A products row ready to save (snake_case, as the table wants it). */
export interface ProductRow {
  name: string
  sku: string | null
  category: string | null
  description: string | null
  price_type: PriceType
  price: number | null
  price_max: number | null
  currency: string
  unit: string | null
  min_order: number | null
  tax_rate: number | null
  tax_code: string | null
  specs: Spec[]
  images: string[]
  brochure_url: string | null
  brochure_name: string | null
  link: string | null
  stock: number | null
  active: boolean
}

export type CheckResult = { ok: true; row: ProductRow } | { ok: false; errors: Partial<Record<keyof ProductRow, ProductError>> }

/** Money in the input: numbers, or text like "₹1,250.50". */
export function parseMoney(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null
  if (typeof v !== 'string') return null
  // The number in the text ("Rs. 1,250.50/-" → 1250.5); anything else in it must be a currency mark.
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(v)
  if (!m) return null
  const rest = (v.slice(0, m.index) + v.slice(m.index + m[0].length)).replace(/rs\.?|inr|usd|eur|gbp|aed|[₹$€£/\-\s]/gi, '')
  if (rest) return null
  const n = Number(m[0].replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const text = (v: unknown, max: number): { value: string | null; tooLong: boolean } => {
  if (v == null) return { value: null, tooLong: false }
  const s = String(v).replace(/\s+/g, ' ').trim()
  return { value: s || null, tooLong: s.length > max }
}

/** Links we keep: our own media (/api/media/…) or http(s) addresses. */
export function safeMediaUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s || s.length > LIMITS.link) return null
  if (s.startsWith('/api/media/')) return s
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : null
}

/**
 * Checks a product someone typed or imported. `input` uses the camelCase
 * names of Product; anything missing takes its default.
 */
export function checkProduct(input: Record<string, unknown>, defaults: { currency: string }): CheckResult {
  const errors: Partial<Record<keyof ProductRow, ProductError>> = {}
  const name = text(input.name, LIMITS.name)
  if (!name.value) errors.name = 'nameRequired'
  else if (name.tooLong) errors.name = 'nameTooLong'

  const field = (key: keyof ProductRow, v: unknown, max: number) => {
    const t = text(v, max)
    if (t.tooLong) errors[key] = 'tooLong'
    return t.value
  }
  const sku = field('sku', input.sku, LIMITS.sku)
  const category = field('category', input.category, LIMITS.category)
  const unit = field('unit', input.unit, LIMITS.unit)
  const taxCode = field('tax_code', input.taxCode, LIMITS.taxCode)
  const brochureName = field('brochure_name', input.brochureName, LIMITS.brochureName)
  const description = input.description == null ? null : String(input.description).trim() || null
  if (description && description.length > LIMITS.description) errors.description = 'tooLong'

  const priceType: PriceType = (PRICE_TYPES as readonly string[]).includes(String(input.priceType)) ? (input.priceType as PriceType) : 'fixed'
  let price = input.price == null || input.price === '' ? null : parseMoney(input.price)
  let priceMax = input.priceMax == null || input.priceMax === '' ? null : parseMoney(input.priceMax)
  if ((input.price != null && input.price !== '' && price == null) || (price != null && price < 0)) errors.price = 'priceInvalid'
  if (priceType === 'fixed' && price == null && !errors.price) errors.price = 'priceRequired'
  if (priceType === 'range') {
    if (price == null && !errors.price) errors.price = 'priceRequired'
    if (priceMax == null || (price != null && priceMax < price)) errors.price_max = 'rangeInvalid'
  }
  if (priceType === 'on_request') {
    price = null
    priceMax = null
  }
  if (priceType === 'fixed') priceMax = null

  const currency = typeof input.currency === 'string' && input.currency.trim() ? input.currency.trim().toUpperCase() : defaults.currency
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = 'currencyInvalid'

  const minOrder = input.minOrder == null || input.minOrder === '' ? null : num(input.minOrder)
  if (input.minOrder != null && input.minOrder !== '' && (minOrder == null || minOrder <= 0)) errors.min_order = 'minOrderInvalid'
  const taxRate = input.taxRate == null || input.taxRate === '' ? null : num(String(input.taxRate).replace('%', ''))
  if (input.taxRate != null && input.taxRate !== '' && (taxRate == null || taxRate < 0 || taxRate > 100)) errors.tax_rate = 'taxRateInvalid'
  const stock = input.stock == null || input.stock === '' ? null : num(input.stock)
  if (input.stock != null && input.stock !== '' && (stock == null || stock < 0 || !Number.isInteger(stock))) errors.stock = 'stockInvalid'

  const link = input.link == null || input.link === '' ? null : String(input.link).trim()
  if (link && (link.length > LIMITS.link || !/^https?:\/\/\S+$/i.test(link))) errors.link = 'linkInvalid'

  const rawImages = Array.isArray(input.images) ? input.images : input.images ? [input.images] : []
  const images = rawImages.map(safeMediaUrl)
  if (images.some((u) => u == null) || images.length > LIMITS.images) errors.images = 'mediaInvalid'
  const brochureUrl = input.brochureUrl == null || input.brochureUrl === '' ? null : safeMediaUrl(input.brochureUrl)
  if (input.brochureUrl && !brochureUrl) errors.brochure_url = 'mediaInvalid'

  const specs: Spec[] = []
  for (const s of Array.isArray(input.specs) ? input.specs : []) {
    if (!s || typeof s !== 'object') continue
    const label = text((s as Spec).label, LIMITS.specLabel)
    const value = text((s as Spec).value, LIMITS.specValue)
    if (!label.value || !value.value) continue
    if (label.tooLong || value.tooLong) errors.specs = 'tooLong'
    specs.push({ label: label.value, value: value.value })
  }
  if (specs.length > LIMITS.specs) errors.specs = 'tooLong'

  if (Object.keys(errors).length) return { ok: false, errors }
  return {
    ok: true,
    row: {
      name: name.value as string,
      sku,
      category,
      description,
      price_type: priceType,
      price,
      price_max: priceMax,
      currency,
      unit,
      min_order: minOrder,
      tax_rate: taxRate,
      tax_code: taxCode,
      specs,
      images: images as string[],
      brochure_url: brochureUrl,
      brochure_name: brochureUrl ? brochureName : null,
      link,
      stock: stock == null ? null : Math.floor(stock),
      active: input.active !== false,
    },
  }
}

// ------------------------------------------------------------
// Prices in words, and the text sent on WhatsApp
// ------------------------------------------------------------

export type Money = (value: number, currency: string) => string

/** Money with paise/cents only when there are any (₹1,200 or ₹12.50). */
export const formatPrice: Money = (value, currency) => {
  const fraction = Math.round(value * 100) % 100 !== 0
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: fraction ? 2 : 0,
      maximumFractionDigits: fraction ? 2 : 0,
    }).format(value)
  } catch {
    return `${currency} ${value}`
  }
}

export interface PriceWords {
  onRequest: string
  /** e.g. "₹1,200 / kg" — receives the price and the unit. */
  perUnit: (price: string, unit: string) => string
}

export function priceText(p: Pick<Product, 'priceType' | 'price' | 'priceMax' | 'currency' | 'unit'>, money: Money, words: PriceWords): string {
  if (p.priceType === 'on_request' || p.price == null) return words.onRequest
  const amount = p.priceType === 'range' && p.priceMax != null ? `${money(p.price, p.currency)} – ${money(p.priceMax, p.currency)}` : money(p.price, p.currency)
  return p.unit ? words.perUnit(amount, p.unit) : amount
}

export interface CaptionWords extends PriceWords {
  price: string
  minOrder: (qty: string, unit: string | null) => string
  inStock: (qty: string) => string
  outOfStock: string
  more: string
}

/** Meta's caption limit for images; plain text messages allow more, but a card should stay short. */
export const CAPTION_MAX = 1024

/** The text sent with a product in a chat (WhatsApp formatting: *bold*). */
export function productCaption(p: Product, money: Money, words: CaptionWords, count: (n: number) => string = String): string {
  const lines: string[] = [`*${p.name}*`]
  lines.push(`${words.price}: ${priceText(p, money, words)}`)
  if (p.minOrder != null) lines.push(words.minOrder(count(p.minOrder), p.unit))
  if (p.stock != null) lines.push(p.stock > 0 ? words.inStock(count(p.stock)) : words.outOfStock)
  if (p.description) {
    const d = p.description.length > 300 ? `${p.description.slice(0, 297).trimEnd()}…` : p.description
    lines.push('', d)
  }
  if (p.specs.length) {
    lines.push('')
    for (const s of p.specs.slice(0, 6)) lines.push(`• ${s.label}: ${s.value}`)
  }
  if (p.link) lines.push('', `${words.more}: ${p.link}`)
  const out = lines.join('\n')
  return out.length > CAPTION_MAX ? `${out.slice(0, CAPTION_MAX - 1).trimEnd()}…` : out
}

// ------------------------------------------------------------
// Spreadsheet import
// ------------------------------------------------------------

export const IMPORT_FIELDS = [
  'name', 'sku', 'category', 'description', 'price', 'priceMax', 'priceType', 'currency', 'unit', 'minOrder',
  'taxRate', 'taxCode', 'stock', 'image', 'brochure', 'link', 'active',
] as const
export type ImportField = (typeof IMPORT_FIELDS)[number]
/** A column: one of the fields, a spec (with its label), or left out. */
export type ColumnMap = ImportField | { spec: string } | null

const SYNONYMS: Record<ImportField, string[]> = {
  name: ['name', 'product', 'product name', 'item', 'item name', 'title', 'service', 'service name'],
  sku: ['sku', 'code', 'product code', 'item code', 'model', 'model no', 'part number', 'article'],
  category: ['category', 'type', 'group', 'collection', 'product type'],
  description: ['description', 'details', 'about', 'body', 'body html'],
  price: ['price', 'rate', 'mrp', 'selling price', 'unit price', 'price min', 'min price', 'variant price', 'regular price', 'amount'],
  priceMax: ['price max', 'max price', 'maximum price', 'price to', 'upto price'],
  priceType: ['price type', 'pricing'],
  currency: ['currency'],
  unit: ['unit', 'uom', 'unit of measure', 'per'],
  minOrder: ['min order', 'minimum order', 'moq', 'min qty', 'minimum quantity', 'min order qty'],
  taxRate: ['tax', 'tax rate', 'gst', 'gst rate', 'gst %', 'vat', 'tax %'],
  taxCode: ['hsn', 'hsn code', 'sac', 'hsn/sac', 'tax code'],
  stock: ['stock', 'quantity', 'qty', 'inventory', 'variant inventory qty', 'stock quantity', 'available'],
  image: ['image', 'image url', 'photo', 'picture', 'image src', 'images'],
  brochure: ['brochure', 'brochure url', 'catalogue', 'catalog pdf', 'pdf'],
  link: ['link', 'url', 'product url', 'website', 'page'],
  active: ['active', 'status', 'published', 'enabled', 'visible'],
}

const norm = (h: string) => h.toLowerCase().replace(/[_\-.:()]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Guesses what each column holds from its heading. "Spec: Size" (or "Size (spec)") becomes a spec. */
export function autoMapHeaders(headers: readonly unknown[]): ColumnMap[] {
  const used = new Set<ImportField>()
  return headers.map((raw) => {
    const h = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
    if (!h) return null
    const spec = /^(?:spec|specs|specification|attribute|feature)\s*[:\-–]\s*(.+)$/i.exec(h) ?? /^(.+?)\s*\((?:spec|specification)\)$/i.exec(h)
    if (spec) return { spec: spec[1].trim().slice(0, LIMITS.specLabel) }
    const n = norm(h)
    for (const f of IMPORT_FIELDS) {
      if (used.has(f)) continue
      if (SYNONYMS[f].includes(n)) {
        used.add(f)
        return f
      }
    }
    return null
  })
}

const ON_REQUEST = /^(on request|price on request|por|ask|ask for price|enquire|inquire|call|contact us|negotiable)$/i
const FALSE_WORDS = /^(no|false|0|inactive|draft|hidden|archived|off|n)$/i

export type Cell = string | number | null

/**
 * Turns spreadsheet rows (after the heading row) into product input,
 * using the column choices. Empty rows are dropped. A price cell like
 * "1200-1500" becomes a range; "On request" becomes price on request.
 */
export function rowsToInput(rows: readonly (readonly Cell[])[], columns: readonly ColumnMap[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const row of rows) {
    if (!row.some((c) => c != null && String(c).trim() !== '')) continue
    const input: Record<string, unknown> = { specs: [] as Spec[], images: [] as string[] }
    columns.forEach((col, i) => {
      const cell = row[i]
      if (col == null || cell == null || String(cell).trim() === '') return
      const value = typeof cell === 'number' ? cell : String(cell).trim()
      if (typeof col === 'object') {
        ;(input.specs as Spec[]).push({ label: col.spec, value: String(value) })
        return
      }
      switch (col) {
        case 'image':
          for (const u of String(value).split(/[\s,;|]+/)) if (u) (input.images as string[]).push(u)
          break
        case 'brochure':
          input.brochureUrl = String(value)
          break
        case 'active':
          input.active = !FALSE_WORDS.test(String(value))
          break
        case 'priceType': {
          const v = String(value).toLowerCase()
          input.priceType = ON_REQUEST.test(v) || v.includes('request') ? 'on_request' : v.includes('range') ? 'range' : 'fixed'
          break
        }
        case 'price': {
          const s = String(value)
          const range = /^\s*([^\s-–]+)\s*(?:-|–|to)\s*([^\s-–]+)\s*$/i.exec(s)
          if (typeof value === 'string' && ON_REQUEST.test(s)) input.priceTypeFromPrice = 'on_request'
          else if (typeof value === 'string' && range && parseMoney(range[1]) != null && parseMoney(range[2]) != null) {
            input.price = range[1]
            input.priceMax = range[2]
            input.priceTypeFromPrice = 'range'
          } else input.price = value
          break
        }
        default:
          input[col] = value
      }
    })
    // The price cell decides the kind of price unless a column says it outright.
    if (input.priceType == null) {
      input.priceType = input.priceTypeFromPrice ?? (input.priceMax != null ? 'range' : input.price != null ? 'fixed' : 'on_request')
    }
    delete input.priceTypeFromPrice
    if (!(input.images as string[]).length) delete input.images
    out.push(input)
  }
  return out
}

/** Distinct categories in the order first seen (for filters and suggestions). */
export function categoriesOf(products: readonly Pick<Product, 'category'>[]): string[] {
  const seen = new Map<string, string>()
  for (const p of products) if (p.category && !seen.has(p.category.toLowerCase())) seen.set(p.category.toLowerCase(), p.category)
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

/** Matches a search against name, code, category and description. */
export function matchesSearch(p: Pick<Product, 'name' | 'sku' | 'category' | 'description'>, q: string): boolean {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const hay = [p.name, p.sku, p.category, p.description].filter(Boolean).join(' ').toLowerCase()
  return terms.every((t) => hay.includes(t))
}
