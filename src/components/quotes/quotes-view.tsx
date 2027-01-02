'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { FileText, Plus, Search, Settings2 } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { PageHeader } from '@/components/layout/page-header'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/dashboard/skeleton'
import { formatPrice } from '@/components/products/use-products'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { quoteLabel, quoteStats, type QuoteStatus } from '@/lib/quotes/quotes'
import { cn } from '@/lib/utils'
import { STATUS_TONE } from './quote-editor'
import { QuoteSettingsDialog } from './quote-settings'
import { useQuoteSettings, useQuotes } from './use-quotes'

const FILTERS = ['all', 'draft', 'sent', 'accepted', 'declined', 'expired'] as const
type Filter = (typeof FILTERS)[number]

/** Quotations (roadmap #82): every quotation, quote-to-win numbers and settings. */
export function QuotesView() {
  const t = useTranslations('Quotes')
  const format = useFormatter()
  const router = useRouter()
  const params = useSearchParams()
  const { accountRole, defaultCurrency } = useAuth()
  const admin = accountRole ? canEditSettings(accountRole) : false
  const canCreate = accountRole !== 'viewer'
  const { quotes, error } = useQuotes()
  const { settings, setSettings } = useQuoteSettings()
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const settingsOpen = params.get('settings') === '1'
  const setSettingsOpen = (open: boolean) => router.replace(open ? '/quotes?settings=1' : '/quotes')

  const currency = defaultCurrency || 'INR'
  const stats = useMemo(() => quoteStats((quotes ?? []).filter((x) => x.currency === currency)), [quotes, currency])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (quotes ?? []).filter((x) => {
      if (filter !== 'all' && x.status !== filter) return false
      if (filter === 'all' && x.status === 'replaced') return false
      if (!needle) return true
      return [x.number, x.title, x.contact?.name, x.contact?.phone].filter(Boolean).join(' ').toLowerCase().includes(needle)
    })
  }, [quotes, filter, q])

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileText}
        title={t('title')}
        description={t('description')}
        actions={
          <div className="flex flex-wrap gap-2">
            {admin ? (
              <Button variant="outline" onClick={() => setSettingsOpen(true)}>
                <Settings2 className="mr-1.5 size-4" />
                {t('settingsButton')}
              </Button>
            ) : null}
            {canCreate ? (
              <Link href="/quotes/new" className={buttonVariants()}>
                <Plus className="mr-1.5 size-4" />
                {t('newQuote')}
              </Link>
            ) : null}
          </div>
        }
      />

      {quotes && quotes.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('stats.sent')} value={format.number(stats.sent)} />
          <Stat label={t('stats.waiting')} value={format.number(stats.waiting)} />
          <Stat label={t('stats.winRate')} value={stats.winRate == null ? '–' : `${stats.winRate}%`} hint={t('stats.winRateHint')} />
          <Stat label={t('stats.acceptedValue')} value={formatPrice(stats.acceptedValue, currency)} hint={t('stats.acceptedCount', { count: stats.accepted })} />
        </div>
      ) : null}

      {quotes && quotes.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('filterLabel')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilter(f)}
                className={cn('rounded-full px-3 py-1 text-sm', filter === f ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
              >
                {t(`filters.${f}`)}
              </button>
            ))}
          </div>
          <div className="relative ml-auto min-w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} className="pl-8" aria-label={t('search')} />
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
      ) : !quotes ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : !quotes.length ? (
        <div className="rounded-lg border border-dashed border-border px-6 py-14 text-center">
          <FileText className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium text-foreground">{t('emptyTitle')}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t('emptyBody')}</p>
          {canCreate ? (
            <Link href="/quotes/new" className={cn(buttonVariants(), 'mt-4')}>
              <Plus className="mr-1.5 size-4" />
              {t('newQuote')}
            </Link>
          ) : null}
        </div>
      ) : !shown.length ? (
        <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('noMatch')}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {shown.map((x) => (
            <li key={x.id}>
              <Link href={`/quotes/${x.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{quoteLabel(x, t('draft'))}</span>
                    <Badge className={cn('border-0', STATUS_TONE[x.status as QuoteStatus])}>{t(`status.${x.status}`)}</Badge>
                    {x.status === 'sent' && x.viewedAt ? <span className="text-xs text-muted-foreground">{t('opened')}</span> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{[x.contact?.name || x.contact?.phone, x.title].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium tabular-nums text-foreground">{formatPrice(x.total, x.currency)}</p>
                  <p className="text-xs text-muted-foreground">{format.dateTime(new Date(x.sentAt ?? x.createdAt), { day: 'numeric', month: 'short' })}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {admin && settings ? (
        <QuoteSettingsDialog key={settingsOpen ? 'open' : 'closed'} open={settingsOpen} onOpenChange={setSettingsOpen} settings={settings} onSaved={setSettings} />
      ) : null}
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
