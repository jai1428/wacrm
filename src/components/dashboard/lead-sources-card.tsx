'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { createClient } from '@/lib/supabase/client'
import { summarizeSources, type SourceReportRow, type SourceSummary, type SourceTotal } from '@/lib/leads/source-report'
import { Skeleton } from './skeleton'

function TopList({ title, items, empty }: { title: string; items: SourceTotal[]; empty: string }) {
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
                {x.converted > 0 && <span className="text-status-good"> · {x.converted} won</span>}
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
        <CardTitle>Where leads come from</CardTitle>
        <CardDescription>
          New contacts in the last {days} {days === 1 ? 'day' : 'days'}, by source. &quot;Won&quot; counts leads set to Converted.
        </CardDescription>
        <CardAction>
          <Link href="/contacts" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            Contacts
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!s ? (
          <Skeleton className="h-44 w-full" />
        ) : s.total === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No new leads in this period.</p>
        ) : (
          <div className="space-y-5">
            <ul className="space-y-2.5">
              {s.bySource.map((x) => {
                const share = x.leads / s.total
                return (
                  <li key={x.key}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="text-foreground">{x.label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {x.leads} ({Math.round(share * 100)}%)
                        {x.converted > 0 && <span className="text-status-good"> · {x.converted} won</span>}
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
              <TopList title="Top short links" items={s.topLinks} empty="No leads from short links yet." />
              <TopList title="Top ads" items={s.topAds} empty="No leads from ads yet." />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
