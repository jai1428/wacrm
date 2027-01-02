'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Copy, ExternalLink, FileDown, FileText, Loader2, Package, Plus, RefreshCw, Save, Search, Send, Trash2 } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { quoteCurrencyOptions, suggestQuoteCurrency } from '@/lib/quotes/currency'
import { Textarea } from '@/components/ui/textarea'
import { formatPrice, useCaptionWords, useProducts } from '@/components/products/use-products'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { matchesSearch, priceText } from '@/lib/catalog/products'
import { contactSearchFilter } from '@/lib/contacts/search-filter'
import {
  QUOTE_COLUMNS,
  TAX_MODES,
  computeTotals,
  emptyLine,
  lineFromProduct,
  parseQuote,
  quoteLabel,
  type Quote,
  type QuoteLine,
  type QuoteStatus,
  type TaxMode,
} from '@/lib/quotes/quotes'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { useQuoteSettings, useTaxLabel } from './use-quotes'

interface ContactOption {
  id: string
  name: string | null
  phone: string | null
}
interface DealOption {
  id: string
  title: string
  value: number | null
}

export const STATUS_TONE: Record<QuoteStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-primary/10 text-primary',
  accepted: 'bg-status-good/15 text-status-good',
  declined: 'bg-status-serious/10 text-status-serious',
  expired: 'bg-status-warning/15 text-status-warning',
  replaced: 'bg-muted text-muted-foreground',
}

const addDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
const numText = (n: number) => (n ? String(n) : '')

/** Create, edit and send a quotation; a sent one is shown read-only with its actions. */
export function QuoteEditor({ id, initialContactId, initialDealId }: { id: string | null; initialContactId?: string | null; initialDealId?: string | null }) {
  const t = useTranslations('Quotes')
  const format = useFormatter()
  const router = useRouter()
  const { accountId, accountRole, defaultCurrency } = useAuth()
  const admin = accountRole ? canEditSettings(accountRole) : false
  const canEdit = accountRole !== 'viewer'
  const { settings } = useQuoteSettings()
  const taxLabel = useTaxLabel()

  const [quote, setQuote] = useState<Quote | null>(null)
  const [loading, setLoading] = useState(!!id)
  const [contact, setContact] = useState<ContactOption | null>(null)
  const [contactSearch, setContactSearch] = useState('')
  const [contactOptions, setContactOptions] = useState<ContactOption[]>([])
  const [deals, setDeals] = useState<DealOption[]>([])
  const [dealId, setDealId] = useState<string | null>(initialDealId ?? null)
  const [title, setTitle] = useState('')
  const [currency, setCurrency] = useState(defaultCurrency || 'INR')
  // Once a teammate picks the currency (or it's a saved quotation), the customer no longer changes it.
  const [currencyPicked, setCurrencyPicked] = useState(false)
  const [taxMode, setTaxMode] = useState<TaxMode | null>(null)
  const [items, setItems] = useState<QuoteLine[]>([emptyLine()])
  const [extraDiscount, setExtraDiscount] = useState('')
  const [shipping, setShipping] = useState('')
  const [validUntil, setValidUntil] = useState<string | null>(null)
  const [notes, setNotes] = useState<string | null>(null)
  const [terms, setTerms] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'save' | 'send' | 'copy' | 'delete'>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [sentLink, setSentLink] = useState<{ link: string; reason: string | null; detail: string | null } | null>(null)

  const readOnly = !canEdit || (quote !== null && quote.status !== 'draft')
  const mode = taxMode ?? settings?.taxMode ?? 'single'

  /** Picks the customer; until a currency is chosen, the customer's number sets it (+91 → INR…). */
  const pickContact = useCallback(
    (c: ContactOption) => {
      setContact(c)
      if (!currencyPicked) setCurrency(suggestQuoteCurrency(c.phone, defaultCurrency))
    },
    [currencyPicked, defaultCurrency],
  )

  // Load an existing quotation.
  useEffect(() => {
    if (!id || !accountId) return
    let live = true
    void createClient()
      .from('quotations')
      .select(`${QUOTE_COLUMNS}, contact:contacts(id, name, phone)`)
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (!live) return
        const q = parseQuote(data)
        setLoading(false)
        if (!q) return
        setQuote(q)
        setContact({ id: q.contactId, name: q.contact?.name ?? null, phone: q.contact?.phone ?? null })
        setDealId(q.dealId)
        setTitle(q.title ?? '')
        setCurrency(q.currency)
        setCurrencyPicked(true)
        setTaxMode(q.taxMode)
        setItems(q.items.length ? q.items : [emptyLine()])
        setExtraDiscount(numText(q.extraDiscount))
        setShipping(numText(q.shipping))
        setValidUntil(q.validUntil)
        setNotes(q.notes)
        setTerms(q.terms)
      })
    return () => {
      live = false
    }
  }, [id, accountId])

  // A new quotation starts with the workspace's defaults, and the contact from the link.
  useEffect(() => {
    if (id || !settings) return
    const timer = setTimeout(() => {
      setValidUntil((v) => v ?? addDays(settings.validityDays))
      setNotes((n) => n ?? settings.notes)
      setTerms((x) => x ?? settings.terms)
    }, 0)
    return () => clearTimeout(timer)
  }, [id, settings])
  useEffect(() => {
    if (id || !initialContactId || !accountId) return
    void createClient()
      .from('contacts')
      .select('id, name, phone')
      .eq('id', initialContactId)
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => data && pickContact(data as ContactOption))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the contact in the link
  }, [id, initialContactId, accountId])

  // Contact search.
  useEffect(() => {
    if (readOnly || !accountId) return
    const timer = setTimeout(async () => {
      let q = createClient().from('contacts').select('id, name, phone').eq('account_id', accountId).order('name').limit(20)
      const filter = contactSearchFilter(contactSearch)
      if (filter) q = q.or(filter)
      const { data } = await q
      setContactOptions((data ?? []) as ContactOption[])
    }, contactSearch ? 250 : 0)
    return () => clearTimeout(timer)
  }, [contactSearch, readOnly, accountId])

  // The contact's open deals.
  useEffect(() => {
    if (!contact || !accountId) return
    let live = true
    void createClient()
      .from('deals')
      .select('id, title, value, status')
      .eq('account_id', accountId)
      .eq('contact_id', contact.id)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (!live) return
        const rows = (data ?? []) as (DealOption & { status: string })[]
        setDeals(rows.filter((d) => d.status === 'open' || d.id === dealId))
      })
    return () => {
      live = false
    }
  }, [contact, accountId, dealId])

  const totals = useMemo(() => computeTotals(items, { extraDiscount: Number(extraDiscount) || 0, shipping: Number(shipping) || 0, taxMode: mode }), [items, extraDiscount, shipping, mode])
  const money = (v: number) => formatPrice(v, currency)

  const setLine = (i: number, patch: Partial<QuoteLine>) => setItems((list) => list.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const numberPatch = (v: string) => (v === '' ? 0 : Number(v.replace(/,/g, '')))

  const payload = () => ({
    contactId: contact?.id,
    dealId,
    title,
    currency,
    taxMode: mode,
    items,
    extraDiscount: Number(extraDiscount) || 0,
    shipping: Number(shipping) || 0,
    validUntil,
    notes,
    terms,
  })

  /** Saves the draft; returns it (or null after showing the problem). */
  const save = async (): Promise<Quote | null> => {
    if (!contact) {
      toast.error(t('errors.contactRequired'))
      return null
    }
    const res = await fetch(quote ? `/api/quotations/${quote.id}` : '/api/quotations', {
      method: quote ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload()),
    })
    const body = (await res.json().catch(() => ({}))) as { quote?: Quote; errors?: { field: string; error: string }[] }
    if (!res.ok || !body.quote) {
      const first = body.errors?.[0]
      toast.error(first ? t(`errors.${first.error}`) : t('saveFailed'))
      return null
    }
    setQuote(body.quote)
    if (!quote) router.replace(`/quotes/${body.quote.id}`)
    return body.quote
  }

  const onSave = async () => {
    setBusy('save')
    const q = await save()
    setBusy(null)
    if (q) toast.success(t('saved'))
  }

  const onSend = async () => {
    setBusy('send')
    try {
      const q = await save()
      if (!q) return
      const res = await fetch(`/api/quotations/${q.id}/send`, { method: 'POST' })
      const body = (await res.json().catch(() => ({}))) as { quote?: Quote; delivered?: boolean; reason?: string | null; detail?: string | null; link?: string | null; code?: string }
      if (!res.ok || !body.quote) {
        toast.error(body.code === 'empty' ? t('errors.noLines') : t('sendFailed'))
        return
      }
      setQuote(body.quote)
      if (body.delivered) toast.success(t('sentOk'))
      else if (body.link) setSentLink({ link: body.link, reason: body.reason ?? null, detail: body.detail ?? null })
    } finally {
      setBusy(null)
    }
  }

  const onCopy = async (kind: 'revise' | 'duplicate') => {
    if (!quote) return
    setBusy('copy')
    const res = await fetch(`/api/quotations/${quote.id}/copy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
    const body = (await res.json().catch(() => ({}))) as { quote?: Quote }
    setBusy(null)
    if (!res.ok || !body.quote) {
      toast.error(t('copyFailed'))
      return
    }
    toast.success(kind === 'revise' ? t('revised') : t('duplicated'))
    router.push(`/quotes/${body.quote.id}`)
  }

  const onDelete = async () => {
    if (!quote || !window.confirm(t('deleteConfirm'))) return
    setBusy('delete')
    const res = await fetch(`/api/quotations/${quote.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!res.ok) {
      toast.error(t('deleteFailed'))
      return
    }
    toast.success(t('deleted'))
    router.push('/quotes')
  }

  const link = quote?.publicToken ? `${typeof window !== 'undefined' ? window.location.origin : ''}/q/${quote.publicToken}` : null
  const copyLink = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      toast.success(t('linkCopied'))
    } catch {
      toast.error(t('linkCopyFailed'))
    }
  }

  if (loading) return <div className="flex justify-center py-20 text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>
  if (id && !quote) return <p className="py-20 text-center text-sm text-muted-foreground">{t('notFound')}</p>

  const label = quote ? quoteLabel(quote, t('draft')) : t('newQuote')
  const canDelete = quote && (admin || (quote.status === 'draft' && canEdit))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/quotes" className={buttonVariants({ variant: 'ghost', size: 'sm' })} aria-label={t('back')}>
            <ArrowLeft className="size-4" />
          </Link>
          <h1 className="text-xl font-semibold text-foreground">{label}</h1>
          {quote ? <Badge className={cn('border-0', STATUS_TONE[quote.status])}>{t(`status.${quote.status}`)}</Badge> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {quote ? (
            <a href={`/api/quotations/${quote.id}/pdf`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              <FileDown className="mr-1.5 size-4" />
              {quote.status === 'draft' ? t('previewPdf') : t('downloadPdf')}
            </a>
          ) : null}
          {link ? (
            <>
              <Button variant="outline" size="sm" onClick={() => void copyLink()}>
                <Copy className="mr-1.5 size-4" />
                {t('copyLink')}
              </Button>
              <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                <ExternalLink className="mr-1.5 size-4" />
                {t('customerPage')}
              </a>
            </>
          ) : null}
          {quote && canEdit && quote.status !== 'draft' && quote.status !== 'accepted' && quote.status !== 'replaced' ? (
            <Button variant="outline" size="sm" onClick={() => void onCopy('revise')} disabled={busy !== null}>
              <RefreshCw className="mr-1.5 size-4" />
              {t('revise')}
            </Button>
          ) : null}
          {quote && canEdit ? (
            <Button variant="outline" size="sm" onClick={() => void onCopy('duplicate')} disabled={busy !== null}>
              <Copy className="mr-1.5 size-4" />
              {t('duplicate')}
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="outline" size="sm" onClick={() => void onDelete()} disabled={busy !== null} aria-label={t('delete')}>
              <Trash2 className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      {quote && quote.status !== 'draft' ? <StatusLine quote={quote} /> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('customer')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t('contact')}</Label>
                {readOnly || contact ? (
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                    <span>
                      <span className="font-medium text-foreground">{contact?.name || contact?.phone || '–'}</span>
                      {contact?.name && contact.phone ? <span className="ml-2 text-muted-foreground">{contact.phone}</span> : null}
                    </span>
                    {!readOnly ? (
                      <Button variant="ghost" size="sm" onClick={() => { setContact(null); setDealId(null) }}>
                        {t('change')}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} placeholder={t('searchContact')} className="pl-8" aria-label={t('searchContact')} />
                    </div>
                    <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border">
                      {contactOptions.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => pickContact(c)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted">
                            <span className="font-medium text-foreground">{c.name || c.phone}</span>
                            {c.name ? <span className="text-muted-foreground">{c.phone}</span> : null}
                          </button>
                        </li>
                      ))}
                      {!contactOptions.length ? <li className="px-3 py-2 text-sm text-muted-foreground">{t('noContacts')}</li> : null}
                    </ul>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>{t('deal')}</Label>
                <Select value={dealId ?? '__none'} onValueChange={(v) => setDealId(v === '__none' ? null : String(v))} disabled={readOnly || !contact}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">{t('noDeal')}</SelectItem>
                    {deals.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('dealHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-title">{t('subject')}</Label>
                <Input id="q-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t('subjectPlaceholder')} disabled={readOnly} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{t('items')}</CardTitle>
              {!readOnly ? (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                    <Package className="mr-1.5 size-4" />
                    {t('addProduct')}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setItems((l) => [...l, emptyLine()])}>
                    <Plus className="mr-1.5 size-4" />
                    {t('addLine')}
                  </Button>
                </div>
              ) : null}
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="pb-2 font-medium">{t('col.item')}</th>
                    <th className="w-20 pb-2 text-right font-medium">{t('col.qty')}</th>
                    <th className="w-20 pb-2 font-medium">{t('col.unit')}</th>
                    <th className="w-28 pb-2 text-right font-medium">{t('col.rate')}</th>
                    <th className="w-16 pb-2 text-right font-medium">{t('col.discount')}</th>
                    <th className="w-16 pb-2 text-right font-medium">{t('col.tax')}</th>
                    <th className="w-28 pb-2 text-right font-medium">{t('col.amount')}</th>
                    {!readOnly ? <th className="w-8" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {items.map((l, i) => (
                    <tr key={i} className="border-t border-border align-top">
                      <td className="py-2 pr-2">
                        <Input value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} placeholder={t('itemPlaceholder')} maxLength={200} disabled={readOnly} aria-label={t('col.item')} />
                        <Input
                          value={l.description ?? ''}
                          onChange={(e) => setLine(i, { description: e.target.value || null })}
                          placeholder={t('descriptionPlaceholder')}
                          maxLength={500}
                          disabled={readOnly}
                          className="mt-1 h-7 text-xs"
                          aria-label={t('descriptionPlaceholder')}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Input inputMode="decimal" value={numText(l.qty)} onChange={(e) => setLine(i, { qty: numberPatch(e.target.value) })} disabled={readOnly} className="text-right" aria-label={t('col.qty')} />
                      </td>
                      <td className="py-2 pr-2">
                        <Input value={l.unit ?? ''} onChange={(e) => setLine(i, { unit: e.target.value || null })} maxLength={30} disabled={readOnly} aria-label={t('col.unit')} />
                      </td>
                      <td className="py-2 pr-2">
                        <Input inputMode="decimal" value={numText(l.unitPrice)} onChange={(e) => setLine(i, { unitPrice: numberPatch(e.target.value) })} disabled={readOnly} className="text-right" aria-label={t('col.rate')} />
                      </td>
                      <td className="py-2 pr-2">
                        <Input inputMode="decimal" value={numText(l.discountPct)} onChange={(e) => setLine(i, { discountPct: numberPatch(e.target.value) })} disabled={readOnly} className="text-right" aria-label={t('col.discount')} />
                      </td>
                      <td className="py-2 pr-2">
                        <Input inputMode="decimal" value={numText(l.taxRate)} onChange={(e) => setLine(i, { taxRate: numberPatch(e.target.value) })} disabled={readOnly || mode === 'none'} className="text-right" aria-label={t('col.tax')} />
                      </td>
                      <td className="py-2 pr-2 pt-4 text-right font-medium tabular-nums text-foreground">{money(totals.lines[i]?.net ?? 0)}</td>
                      {!readOnly ? (
                        <td className="py-2 pt-3">
                          <Button variant="ghost" size="sm" onClick={() => setItems((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [emptyLine()]))} aria-label={t('removeLine')}>
                            <Trash2 className="size-4" />
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('notesAndTerms')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="q-notes">{t('notes')}</Label>
                <Textarea id="q-notes" rows={2} value={notes ?? ''} onChange={(e) => setNotes(e.target.value || null)} maxLength={2000} disabled={readOnly} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-terms">{t('terms')}</Label>
                <Textarea id="q-terms" rows={4} value={terms ?? ''} onChange={(e) => setTerms(e.target.value || null)} maxLength={4000} disabled={readOnly} />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('summary')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="q-currency">{t('currency')}</Label>
                  <Select
                    value={currency}
                    onValueChange={(v) => {
                      setCurrency(String(v))
                      setCurrencyPicked(true)
                    }}
                    disabled={readOnly}
                  >
                    <SelectTrigger id="q-currency" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {quoteCurrencyOptions(currency).map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.code === c.symbol ? c.code : `${c.symbol} ${c.code}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-valid">{t('validUntil')}</Label>
                  <Input id="q-valid" type="date" value={validUntil ?? ''} onChange={(e) => setValidUntil(e.target.value || null)} disabled={readOnly} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t('taxMode')}</Label>
                <Select value={mode} onValueChange={(v) => setTaxMode(v as TaxMode)} disabled={readOnly}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TAX_MODES.map((m) => (
                      <SelectItem key={m} value={m}>
                        {t(`taxModes.${m}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="q-extra">{t('extraDiscount')}</Label>
                  <Input id="q-extra" inputMode="decimal" value={extraDiscount} onChange={(e) => setExtraDiscount(e.target.value)} disabled={readOnly} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="q-ship">{t('freight')}</Label>
                  <Input id="q-ship" inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)} disabled={readOnly} />
                </div>
              </div>
              <dl className="space-y-1.5 border-t border-border pt-3 text-sm">
                <Row label={t('subtotal')} value={money(totals.subtotal)} />
                {totals.discountTotal > 0 ? <Row label={t('discount')} value={`−${money(totals.discountTotal)}`} /> : null}
                {totals.taxes.map((tax) => (
                  <Row key={`${tax.kind}-${tax.rate}`} label={taxLabel(tax)} value={money(tax.amount)} />
                ))}
                {totals.shipping > 0 ? <Row label={t('freight')} value={money(totals.shipping)} /> : null}
                <div className="flex justify-between rounded-md bg-muted px-2 py-1.5 text-base font-semibold text-foreground">
                  <dt>{t('total')}</dt>
                  <dd className="tabular-nums">{money(totals.total)}</dd>
                </div>
              </dl>
              {!readOnly ? (
                <div className="grid gap-2 pt-1">
                  <Button onClick={() => void onSend()} disabled={busy !== null}>
                    {busy === 'send' ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Send className="mr-1.5 size-4" />}
                    {t('send')}
                  </Button>
                  <Button variant="outline" onClick={() => void onSave()} disabled={busy !== null}>
                    {busy === 'save' ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Save className="mr-1.5 size-4" />}
                    {t('saveDraft')}
                  </Button>
                  <p className="text-xs text-muted-foreground">{t('sendHint')}</p>
                </div>
              ) : null}
              {quote?.sentAt ? (
                <p className="text-xs text-muted-foreground">{t('sentOn', { when: format.dateTime(new Date(quote.sentAt), { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
              ) : null}
            </CardContent>
          </Card>
          {admin ? (
            <p className="text-xs text-muted-foreground">
              {t('settingsHint')}{' '}
              <Link href="/quotes?settings=1" className="text-primary underline-offset-4 hover:underline">
                {t('openSettings')}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <AddProductDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={(line) => setItems((list) => [...list.filter((l) => l.name || l.unitPrice), line])} />

      <Dialog open={!!sentLink} onOpenChange={(o) => !o && setSentLink(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('issuedTitle')}</DialogTitle>
            <DialogDescription>{sentLink?.reason === 'no_chat' ? t('issuedNoChat') : t('issuedNotSent')}</DialogDescription>
          </DialogHeader>
          {sentLink?.detail ? <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">{sentLink.detail}</p> : null}
          <div className="flex gap-2">
            <Input value={sentLink?.link ?? ''} readOnly aria-label={t('copyLink')} />
            <Button onClick={() => void copyLink()}>
              <Copy className="mr-1.5 size-4" />
              {t('copyLink')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between px-2 text-muted-foreground">
      <dt>{label}</dt>
      <dd className="tabular-nums text-foreground">{value}</dd>
    </div>
  )
}

function StatusLine({ quote }: { quote: Quote }) {
  const t = useTranslations('Quotes')
  const format = useFormatter()
  const when = (d: string | null) => (d ? format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' }) : '')
  const text =
    quote.status === 'accepted'
      ? t('line.accepted', { name: quote.responseName ?? '', when: when(quote.acceptedAt) })
      : quote.status === 'declined'
        ? t('line.declined', { when: when(quote.declinedAt) })
        : quote.status === 'expired'
          ? t('line.expired')
          : quote.status === 'replaced'
            ? t('line.replaced')
            : quote.viewedAt
              ? t('line.viewed', { when: when(quote.viewedAt) })
              : t('line.waiting')
  return (
    <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
      <p className="text-foreground">{text}</p>
      {quote.responseNote ? <p className="mt-1 text-muted-foreground">“{quote.responseNote}”</p> : null}
    </div>
  )
}

function AddProductDialog({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (l: QuoteLine) => void }) {
  const t = useTranslations('Quotes')
  const { products } = useProducts({ activeOnly: true, enabled: open })
  const words = useCaptionWords()
  const [q, setQ] = useState('')
  const shown = (products ?? []).filter((p) => matchesSearch(p, q)).slice(0, 100)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('pickProduct')}</DialogTitle>
          <DialogDescription>{t('pickProductHint')}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchProducts')} className="pl-8" aria-label={t('searchProducts')} autoFocus />
        </div>
        {!products ? (
          <p className="py-6 text-center text-sm text-muted-foreground">…</p>
        ) : !products.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t('noProducts')}{' '}
            <Link href="/products" className="text-primary underline-offset-4 hover:underline">
              {t('openProducts')}
            </Link>
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {shown.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(lineFromProduct(p))
                    onOpenChange(false)
                    setQ('')
                  }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                >
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[p.sku, priceText(p, formatPrice, words)].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
