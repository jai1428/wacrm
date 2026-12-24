'use client'

import { useTranslations } from 'next-intl'
import { useLeadSourceLabel } from '@/components/leads/lead-panel'
import { useEffect, useState } from 'react'
import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { createClient } from '@/lib/supabase/client'
import { summarizeSources, type SourceReportRow, type SourceSummary, type SourceTotal } from '@/lib/leads/source-report'
import { Skeleton } from './skeleton'

function TopList({ title, items, empty }: { title: string; items: SourceTotal[]; empty: string }) {
  const t = useTranslations('LeadSourcesCard')
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {items.map((x) => (
            <li key={x.key} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate text-foreground">{x.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {x.leads}
                {x.converted > 0 && <span className="text-status-good">{t('won', { count: x.converted })}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** New leads in the dashboard's period, by where they came from. */
export function LeadSourcesCard({ days }: { days: number }) {
  const t = useTranslations('LeadSourcesCard')
  const sourceLabel = useLeadSourceLabel()
  const [summary, setSummary] = useState<{ days: number; data: SourceSummary } | null>(null)

  useEffect(() => {
    let cancelled = false
    const since = new Date()
    since.setHours(0, 0, 0, 0)
    since.setDate(since.getDate() - (days - 1))
    createClient()
      .rpc('lead_source_report', { p_since: since.toISOString() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[dashboard] lead sources failed:', error)
        setSummary({ days, data: summarizeSources((data ?? []) as SourceReportRow[]) })
      })
    return () => {
      cancelled = true
    }
  }, [days])

  const s = summary?.days === days ? summary.data : null

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description', { days })}</CardDescription>
        <CardAction>
          <Link href="/contacts" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            {t('contacts')}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!s ? (
          <Skeleton className="h-44 w-full" />
        ) : s.total === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <div className="space-y-5">
            <ul className="space-y-2.5">
              {s.bySource.map((x) => {
                const share = x.leads / s.total
                return (
                  <li key={x.key}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="text-foreground">{sourceLabel(x.key === 'unknown' ? null : x.key)}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {x.leads} ({Math.round(share * 100)}%)
                        {x.converted > 0 && <span className="text-status-good">{t('won', { count: x.converted })}</span>}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(share * 100, 2)}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2">
              <TopList title={t('topLinks')} items={s.topLinks} empty={t('noLinks')} />
              <TopList title={t('topAds')} items={s.topAds} empty={t('noAds')} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
