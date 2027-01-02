import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

import { BRAND } from '@/lib/brand'
import { formatPrice } from '@/lib/catalog/products'
import { mediaProxyUrl } from '@/lib/storage/media-ref'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import { loadQuoteLogo, type JpegImage } from './logo'
import { renderQuotePdf, type PdfQuote } from './pdf'
import {
  QUOTE_COLUMNS,
  computeTotals,
  parseQuote,
  parseSettings,
  quoteLabel,
  quoteMessage,
  type Quote,
  type QuoteSettings,
  type QuoteSnapshot,
} from './quotes'
import { parseTrueType, type TrueType } from './ttf'

// ------------------------------------------------------------
// Font (DejaVu Sans, free licence), fetched once per server instance
// ------------------------------------------------------------

const FONT_URL = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf'
let fontPromise: Promise<TrueType | null> | null = null

/** The PDF font, or null (Helvetica) when it can't be fetched. A failure is retried on the next PDF. */
export function quoteFont(): Promise<TrueType | null> {
  if (!fontPromise) {
    fontPromise = (async () => {
      try {
        const res = await fetch(FONT_URL, { signal: AbortSignal.timeout(8000) })
        if (!res.ok) throw new Error(`font ${res.status}`)
        return parseTrueType(new Uint8Array(await res.arrayBuffer()))
      } catch (err) {
        console.error('[quotes] font unavailable, using Helvetica:', err)
        fontPromise = null
        return null
      }
    })()
  }
  return fontPromise
}

// ------------------------------------------------------------
// Words on the PDF, the customer page and the WhatsApp message
// (English: the font covers Latin text, and most quotations are in English)
// ------------------------------------------------------------

const DATE_FMT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const formatDate = (d: string | null) => (d ? DATE_FMT.format(new Date(`${d.slice(0, 10)}T00:00:00Z`)) : '')
const qty = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(n)
const pct = (n: number) => `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n)}%`

export const TAX_WORD: Record<'tax' | 'cgst' | 'sgst' | 'igst', string> = { tax: 'GST', cgst: 'CGST', sgst: 'SGST', igst: 'IGST' }

export function publicUrl(token: string): string {
  return `${BRAND.url}/q/${token}`
}

export async function loadSettings(db: SupabaseClient, accountId: string): Promise<QuoteSettings> {
  const { data } = await db.from('quote_settings').select('*').eq('account_id', accountId).maybeSingle()
  return parseSettings(data)
}

export async function loadQuote(db: SupabaseClient, accountId: string, id: string): Promise<Quote | null> {
  const { data } = await db.from('quotations').select(`${QUOTE_COLUMNS}, contact:contacts(name, phone)`).eq('id', id).eq('account_id', accountId).maybeSingle()
  return parseQuote(data)
}

/** The rows, totals and words of a quotation, for the PDF and the customer page. */
export function quoteLayout(q: Quote) {
  const t = computeTotals(q.items, { extraDiscount: q.extraDiscount, shipping: q.shipping, taxMode: q.taxMode })
  const money = (v: number) => formatPrice(v, q.currency)
  const lines = q.items.map((l, i) => ({
    name: l.name,
    description: [l.description, l.taxCode ? `HSN/SAC ${l.taxCode}` : null].filter(Boolean).join(' · ') || null,
    qty: l.unit ? `${qty(l.qty)} ${l.unit}` : qty(l.qty),
    rate: money(l.unitPrice),
    discount: l.discountPct ? pct(l.discountPct) : '–',
    tax: q.taxMode === 'none' ? '–' : pct(l.taxRate),
    amount: money(t.lines[i]?.net ?? 0),
  }))
  const totals: { label: string; value: string; strong?: boolean }[] = [{ label: 'Subtotal', value: money(t.subtotal) }]
  if (t.discountTotal > 0) totals.push({ label: 'Discount', value: `−${money(t.discountTotal)}` })
  if (t.taxes.length) totals.push({ label: 'Taxable amount', value: money(t.taxable) })
  for (const tax of t.taxes) totals.push({ label: `${TAX_WORD[tax.kind]} ${pct(tax.rate)}`, value: money(tax.amount) })
  if (t.shipping > 0) totals.push({ label: 'Delivery charges', value: money(t.shipping) })
  totals.push({ label: 'Total', value: money(t.total), strong: true })
  return { totals, lines, computed: t }
}

/** Business details as they'd be printed now (a draft has no saved copy yet). */
export async function currentBusiness(db: SupabaseClient, accountId: string): Promise<QuoteSnapshot['business']> {
  const [settings, { data: account }] = await Promise.all([loadSettings(db, accountId), db.from('accounts').select('name').eq('id', accountId).maybeSingle()])
  return {
    name: settings.businessName || (account?.name as string | undefined) || null,
    address: settings.businessAddress,
    taxId: settings.businessTaxId,
    phone: settings.businessPhone,
    email: settings.businessEmail,
    logoUrl: settings.logoUrl,
  }
}

export function quotePdf(q: Quote, font: TrueType | null, draftBusiness?: QuoteSnapshot['business'], logo?: JpegImage | null): Uint8Array {
  const s: QuoteSnapshot = q.snapshot ?? { business: draftBusiness ?? { name: null, address: null, taxId: null, phone: null, email: null, logoUrl: null }, customer: { name: q.contact?.name ?? null, phone: q.contact?.phone ?? null, email: null, company: null } }
  const b = s.business
  const c = s.customer
  const label = quoteLabel(q, 'Draft')
  const layout = quoteLayout(q)
  const doc: PdfQuote = {
    title: `Quotation ${label}`,
    heading: 'QUOTATION',
    number: label,
    logo: logo ?? null,
    business: {
      name: b.name,
      lines: [b.address, b.taxId ? `GSTIN ${b.taxId}` : null, [b.phone, b.email].filter(Boolean).join(' · ') || null].filter((x): x is string => !!x),
    },
    customer: { lines: ['Quotation for', c.name || c.phone || 'Customer', c.company, c.phone && c.name ? c.phone : null, c.email].filter((x): x is string => !!x) },
    meta: [
      ['Number', label],
      ['Date', formatDate((q.sentAt ?? q.createdAt).slice(0, 10))],
      ...(q.validUntil ? [['Valid until', formatDate(q.validUntil)] as [string, string]] : []),
    ],
    subject: q.title,
    columns: { item: 'Item', qty: 'Qty', rate: 'Rate', discount: 'Disc.', tax: q.taxMode === 'igst' ? 'IGST' : 'GST', amount: 'Amount' },
    lines: layout.lines,
    totals: layout.totals,
    sections: [
      { heading: 'Notes', text: q.notes ?? '' },
      { heading: 'Terms and conditions', text: q.terms ?? '' },
    ],
    footer: [b.name, label].filter(Boolean).join(' · '),
    pageLabel: (n, total) => `Page ${n} of ${total}`,
  }
  return renderQuotePdf(doc, font)
}

export const pdfFileName = (q: Pick<Quote, 'number' | 'version'>) => `Quotation-${quoteLabel(q, 'draft').replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`

// ------------------------------------------------------------
// Sending
// ------------------------------------------------------------

export type SendResult =
  | { ok: true; quote: Quote; delivered: true }
  | { ok: true; quote: Quote; delivered: false; reason: 'no_chat' | 'send_failed'; detail?: string }
  | { ok: false; reason: 'not_found' | 'not_draft' | 'empty' | 'failed'; detail?: string }

/**
 * Issues a draft (number, link, printed details, validity) and sends it
 * on WhatsApp as a PDF with a short message and the link. The quotation
 * counts as sent even if WhatsApp refuses it (the 24-hour window, say):
 * the teammate can still share the link.
 */
export async function sendQuote(db: SupabaseClient, args: { accountId: string; userId: string; id: string }): Promise<SendResult> {
  const q = await loadQuote(db, args.accountId, args.id)
  if (!q) return { ok: false, reason: 'not_found' }
  if (q.status !== 'draft') return { ok: false, reason: 'not_draft' }
  if (!q.items.length) return { ok: false, reason: 'empty' }

  const [settings, { data: contact }, { data: account }] = await Promise.all([
    loadSettings(db, args.accountId),
    db.from('contacts').select('name, phone, email, company').eq('id', q.contactId).maybeSingle(),
    db.from('accounts').select('name').eq('id', args.accountId).maybeSingle(),
  ])
  let number = q.number
  let version = q.version
  if (!number) {
    const { data, error } = await db.rpc('quotation_next_number', { p_account: args.accountId })
    if (error || !data) return { ok: false, reason: 'failed', detail: error?.message }
    number = data as string
    version = 1
  }
  const today = new Date()
  const validUntil = q.validUntil ?? new Date(today.getTime() + settings.validityDays * 86_400_000).toISOString().slice(0, 10)
  const snapshot: QuoteSnapshot = {
    business: {
      name: settings.businessName || (account?.name as string | undefined) || null,
      address: settings.businessAddress,
      taxId: settings.businessTaxId,
      phone: settings.businessPhone,
      email: settings.businessEmail,
      logoUrl: settings.logoUrl,
    },
    customer: {
      name: (contact?.name as string | null) ?? null,
      phone: (contact?.phone as string | null) ?? null,
      email: (contact?.email as string | null) ?? null,
      company: (contact?.company as string | null) ?? null,
    },
  }
  const token = randomBytes(24).toString('base64url')
  const { data: updated, error } = await db
    .from('quotations')
    .update({
      number,
      version,
      status: 'sent',
      valid_until: validUntil,
      snapshot,
      public_token: token,
      sent_at: new Date().toISOString(),
      sent_by: args.userId,
      notes: q.notes ?? settings.notes,
      terms: q.terms ?? settings.terms,
    })
    .eq('id', q.id)
    .eq('account_id', args.accountId)
    .eq('status', 'draft')
    .select(`${QUOTE_COLUMNS}, contact:contacts(name, phone)`)
    .maybeSingle()
  const issued = parseQuote(updated)
  if (error || !issued) return { ok: false, reason: 'failed', detail: error?.message }
  // A revision replaces the version before it.
  if (issued.parentId) await db.from('quotations').update({ status: 'replaced' }).eq('id', issued.parentId).eq('account_id', args.accountId).eq('status', 'sent')

  // The customer's WhatsApp chat (newest).
  const { data: chat } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', args.accountId)
    .eq('contact_id', issued.contactId)
    .or('channel.is.null,channel.eq.whatsapp')
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()
  if (!chat) return { ok: true, quote: issued, delivered: false, reason: 'no_chat' }

  try {
    const logo = await loadQuoteLogo(db, args.accountId, snapshot.business.logoUrl)
    const pdf = quotePdf(issued, await quoteFont(), undefined, logo)
    const path = `account-${args.accountId}/quotes/${pdfFileName(issued)}`
    const { error: upErr } = await db.storage.from('chat-media').upload(path, pdf, { contentType: 'application/pdf', upsert: true })
    if (upErr) throw new Error(upErr.message)
    const label = quoteLabel(issued, 'Draft')
    const caption = quoteMessage(
      {
        number: label,
        customer: snapshot.customer.name,
        business: snapshot.business.name || BRAND.name,
        total: formatPrice(issued.total, issued.currency),
        validUntil: issued.validUntil ? formatDate(issued.validUntil) : null,
        url: publicUrl(token),
      },
      {
        intro: (name, num, business) => `${name ? `Hi ${name}, here` : 'Here'} is quotation ${num} from ${business}.`,
        total: (amount) => `Total: ${amount}`,
        validUntil: (date) => `Valid until ${date}`,
        link: (url) => `View, accept or ask for changes: ${url}`,
      },
    )
    await sendMessageToConversation(db, args.accountId, {
      conversationId: chat.id as string,
      messageType: 'document',
      mediaUrl: mediaProxyUrl('chat-media', path),
      filename: pdfFileName(issued),
      contentText: caption,
      senderId: args.userId,
    })
    await db.from('quotations').update({ conversation_id: chat.id }).eq('id', issued.id)
    return { ok: true, quote: issued, delivered: true }
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 300) : String(err)
    console.error('[quotes] WhatsApp send failed:', detail)
    return { ok: true, quote: issued, delivered: false, reason: 'send_failed', detail }
  }
}

/** A new draft from a sent quotation: same number, next version. */
export async function reviseQuote(db: SupabaseClient, args: { accountId: string; userId: string; id: string }): Promise<Quote | null> {
  const q = await loadQuote(db, args.accountId, args.id)
  if (!q || !q.number || q.status === 'draft' || q.status === 'accepted') return null
  const { data: latest } = await db.from('quotations').select('version').eq('account_id', args.accountId).eq('number', q.number).order('version', { ascending: false }).limit(1).maybeSingle()
  const { data } = await db
    .from('quotations')
    .insert({
      account_id: args.accountId,
      number: q.number,
      version: Number(latest?.version ?? q.version) + 1,
      parent_id: q.id,
      ...copyFields(q),
      created_by: args.userId,
    })
    .select(QUOTE_COLUMNS)
    .single()
  return parseQuote(data)
}

/** A new draft with the same lines, for the same or another customer. */
export async function duplicateQuote(db: SupabaseClient, args: { accountId: string; userId: string; id: string }): Promise<Quote | null> {
  const q = await loadQuote(db, args.accountId, args.id)
  if (!q) return null
  const { data } = await db
    .from('quotations')
    .insert({ account_id: args.accountId, ...copyFields(q), valid_until: null, created_by: args.userId })
    .select(QUOTE_COLUMNS)
    .single()
  return parseQuote(data)
}

function copyFields(q: Quote) {
  const t = computeTotals(q.items, { extraDiscount: q.extraDiscount, shipping: q.shipping, taxMode: q.taxMode })
  return {
    contact_id: q.contactId,
    deal_id: q.dealId,
    title: q.title,
    currency: q.currency,
    tax_mode: q.taxMode,
    items: q.items,
    extra_discount: q.extraDiscount,
    shipping: q.shipping,
    subtotal: t.subtotal,
    discount_total: t.discountTotal,
    tax_total: t.taxTotal,
    total: t.total,
    notes: q.notes,
    terms: q.terms,
    status: 'draft',
  }
}

// ------------------------------------------------------------
// The customer's side (no sign-in: the link's token is the key)
// ------------------------------------------------------------

export interface PublicQuote {
  quote: Quote
  expired: boolean
}

const todayIso = () => new Date().toISOString().slice(0, 10)

export async function loadPublicQuote(db: SupabaseClient, token: string): Promise<(PublicQuote & { accountId: string }) | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null
  const { data } = await db.from('quotations').select(`${QUOTE_COLUMNS}, account_id`).eq('public_token', token).maybeSingle()
  const quote = parseQuote(data)
  if (!quote || !data) return null
  const expired = quote.status === 'expired' || (quote.status === 'sent' && !!quote.validUntil && quote.validUntil < todayIso())
  return { quote, expired, accountId: data.account_id as string }
}

async function notify(db: SupabaseClient, accountId: string, q: Quote, userIds: (string | null)[], title: string, body: string) {
  const people = [...new Set(userIds.filter((u): u is string => !!u))]
  if (!people.length) return
  await db.from('notifications').insert(people.map((user_id) => ({ account_id: accountId, user_id, type: 'quote', title: title.slice(0, 200), body: body.slice(0, 1000), quotation_id: q.id })))
}

/** First time the customer opens the link: note it and tell the sender. */
export async function markViewed(db: SupabaseClient, p: PublicQuote & { accountId: string }) {
  if (p.quote.viewedAt || p.quote.status !== 'sent') return
  const { data } = await db.from('quotations').update({ viewed_at: new Date().toISOString() }).eq('id', p.quote.id).is('viewed_at', null).select('id')
  if (!data?.length) return
  const who = p.quote.snapshot?.customer.name || p.quote.snapshot?.customer.phone || 'The customer'
  await notify(db, p.accountId, p.quote, [p.quote.createdBy], `Quotation ${quoteLabel(p.quote, '')} was opened`, `${who} opened the quotation.`)
}

export type RespondResult = { ok: true; status: 'accepted' | 'declined' } | { ok: false; reason: 'not_found' | 'answered' | 'expired' }

/** The customer accepts or declines. Accepting marks the deal won with the quotation's value. */
export async function respondToQuote(db: SupabaseClient, args: { token: string; action: 'accept' | 'decline'; name: string | null; note: string | null }): Promise<RespondResult> {
  const p = await loadPublicQuote(db, args.token)
  if (!p) return { ok: false, reason: 'not_found' }
  const q = p.quote
  if (p.expired) {
    if (q.status === 'sent') await db.from('quotations').update({ status: 'expired' }).eq('id', q.id).eq('status', 'sent')
    return { ok: false, reason: 'expired' }
  }
  if (q.status !== 'sent') return { ok: false, reason: 'answered' }
  const now = new Date().toISOString()
  const status = args.action === 'accept' ? 'accepted' : 'declined'
  const { data } = await db
    .from('quotations')
    .update({ status, ...(status === 'accepted' ? { accepted_at: now } : { declined_at: now }), response_name: args.name?.slice(0, 120) || null, response_note: args.note?.slice(0, 1000) || null })
    .eq('id', q.id)
    .eq('status', 'sent')
    .select('id')
  if (!data?.length) return { ok: false, reason: 'answered' }

  let dealOwner: string | null = null
  if (status === 'accepted' && q.dealId) {
    const { data: deal } = await db
      .from('deals')
      .update({ status: 'won', value: q.total, currency: q.currency, closed_at: now })
      .eq('id', q.dealId)
      .eq('account_id', p.accountId)
      .eq('status', 'open')
      .select('assigned_to')
      .maybeSingle()
    if (deal?.assigned_to) {
      const { data: prof } = await db.from('profiles').select('user_id').eq('id', deal.assigned_to).maybeSingle()
      dealOwner = (prof?.user_id as string | undefined) ?? null
    }
  }
  const who = args.name || q.snapshot?.customer.name || q.snapshot?.customer.phone || 'The customer'
  const label = quoteLabel(q, '')
  const amount = formatPrice(q.total, q.currency)
  await notify(
    db,
    p.accountId,
    q,
    [q.createdBy, dealOwner],
    status === 'accepted' ? `Quotation ${label} accepted` : `Quotation ${label} declined`,
    status === 'accepted'
      ? `${who} accepted ${amount}.${q.dealId ? ' The deal is marked won.' : ''}${args.note ? ` Note: ${args.note}` : ''}`
      : `${who} declined.${args.note ? ` Reason: ${args.note}` : ''}`,
  )
  return { ok: true, status }
}
