'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Skeleton } from '@/components/dashboard/skeleton'
import { createClient } from '@/lib/supabase/client'
import { formatCurrency } from '@/lib/currency'
import { browserTimeZone } from '@/lib/dashboard/overview'
import type { Period } from '@/lib/reports/period'
import {
  cohortReady,
  leakiestStage,
  parseCohorts,
  parseStages,
  percent,
  slowestStage,
  toCsv,
  type CohortMonth,
} from '@/lib/reports/report'
import { cn } from '@/lib/utils'
import { DASH, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReport } from './use-report'

/** Owners and admins: how deals move through each pipeline, and what each month's leads became. */
export function StagesReport({ period, months, onMonths }: { period: Period; months: number; onMonths: (m: number) => void }) {
  return (
    <div className="space-y-4">
      <StageTiming period={period} />
      <Cohorts months={months} onMonths={onMonths} />
    </div>
  )
}

function days(v: number | null, t: (k: string, v?: Record<string, number>) => string) {
  return v == null ? DASH : t('days', { days: v })
}

function StageTiming({ period }: { period: Period }) {
  const t = useTranslations('Reports.stages')
  const { data, error, loading } = useReport('report_stages', period, parseStages)
  if (error) return <ReportError />
  if (loading || !data) return <ReportSkeleton />
  const money = (v: number) => formatCurrency(v, data.currency)

  if (data.pipelines.length === 0) {
    return (
      <ReportCard title={t('title')}>
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('noPipelines')}{' '}
          <Link href="/pipelines" className="font-medium text-primary hover:underline">
            {t('openPipelines')}
          </Link>
        </p>
      </ReportCard>
    )
  }

  return (
    <>
      {data.trackedMoves === 0 ? (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{t('justStarted')}</p>
      ) : null}
      {data.pipelines.map((p) => {
        const slow = slowestStage(p)
        const leak = leakiestStage(p)
        return (
          <ReportCard
            key={p.id}
            title={t('pipelineTitle', { name: p.name })}
            description={t('pipelineSummary', { newDeals: p.newDeals, won: p.won, lost: p.lost })}
            csv={{
              filename: `stages-${p.name.replace(/[^\w-]+/g, '-')}-${period.from}-to-${period.to}.csv`,
              build: () =>
                toCsv(
                  [t('col.stage'), t('col.entered'), t('col.openNow'), t('col.openValue'), t('col.medianDays'), t('col.waitingDays'), t('col.movedOn'), t('col.movedBack'), t('col.won'), t('col.lost')],
                  p.stages.map((s) => [s.name, s.entered, s.openNow, s.openValue, s.medianDays ?? '', s.waitingDays ?? '', s.movedOn, s.movedBack, s.won, s.lost]),
                ),
            }}
          >
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="text-muted-foreground">
                {t('daysToWin')}: <span className="font-medium text-foreground tabular-nums">{days(p.daysToWin, t)}</span>
              </span>
              {slow ? (
                <span className="text-muted-foreground">
                  {t('slowest')}: <span className="font-medium text-foreground">{slow.name}</span> ({days(slow.medianDays, t)})
                </span>
              ) : null}
              {leak ? (
                <span className="text-muted-foreground">
                  {t('leakiest')}: <span className="font-medium text-status-serious">{leak.name}</span> ({t('lostCount', { count: leak.lost })})
                </span>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('col.stage')}</TableHead>
                    <TableHead className="text-right">{t('col.entered')}</TableHead>
                    <TableHead className="text-right">{t('col.openNow')}</TableHead>
                    <TableHead className="text-right">{t('col.medianDays')}</TableHead>
                    <TableHead className="text-right">{t('col.waitingDays')}</TableHead>
                    <TableHead className="text-right">{t('col.movedOn')}</TableHead>
                    <TableHead className="text-right">{t('col.movedBack')}</TableHead>
                    <TableHead className="text-right">{t('col.won')}</TableHead>
                    <TableHead className="text-right">{t('col.lost')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {p.stages.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.entered.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {s.openNow.toLocaleString()}
                        {s.openValue > 0 ? <div className="text-xs text-muted-foreground">{money(s.openValue)}</div> : null}
                      </TableCell>
                      <TableCell className={cn('text-right tabular-nums', slow?.id === s.id && 'text-status-serious')}>{days(s.medianDays, t)}</TableCell>
                      <TableCell className="text-right tabular-nums">{days(s.waitingDays, t)}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.movedOn.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.movedBack.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums text-status-good">{s.won ? s.won.toLocaleString() : 0}</TableCell>
                      <TableCell className={cn('text-right tabular-nums', s.lost > 0 && 'text-status-serious')}>{s.lost.toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>
          </ReportCard>
        )
      })}
    </>
  )
}

export const MONTH_CHOICES = [3, 6, 12] as const

function Cohorts({ months, onMonths }: { months: number; onMonths: (m: number) => void }) {
  const t = useTranslations('Reports.cohorts')
  const format = useFormatter()
  const [state, setState] = useState<{ key: number; data: ReturnType<typeof parseCohorts> | null; error: boolean }>({ key: 0, data: null, error: false })

  useEffect(() => {
    let cancelled = false
    createClient()
      .rpc('report_cohorts', { p_months: months, p_tz: browserTimeZone() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[reports] cohorts failed:', error)
        setState({ key: months, data: error ? null : parseCohorts(data), error: !!error })
      })
    return () => {
      cancelled = true
    }
  }, [months])

  const current = state.key === months
  const data = current ? state.data : null
  const monthLabel = (iso: string) => format.dateTime(new Date(`${iso}T00:00:00Z`), { month: 'short', year: 'numeric', timeZone: 'UTC' })
  const cell = (m: CohortMonth, n: number, window: number) =>
    !cohortReady(m, window) ? (
      <span className="text-muted-foreground" title={t('notYet')}>
        {n.toLocaleString()}*
      </span>
    ) : (
      n.toLocaleString()
    )

  return (
    <ReportCard
      title={t('title')}
      description={t('description')}
      action={
        <Select value={String(months)} onValueChange={(v) => onMonths(Number(v))}>
          <SelectTrigger className="w-40" aria-label={t('monthsLabel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MONTH_CHOICES.map((m) => (
              <SelectItem key={m} value={String(m)}>
                {t('months', { months: m })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      csv={
        data?.months.length
          ? {
              filename: `cohorts-${months}-months.csv`,
              build: () =>
                toCsv(
                  [t('col.month'), t('col.leads'), t('col.replied'), t('col.sameDay'), t('col.replyHours'), t('col.inPipeline'), t('col.won30'), t('col.won60'), t('col.won90'), t('col.wonAll'), `${t('col.revenue')} (${data.currency})`],
                  data.months.map((m) => [m.month.slice(0, 7), m.leads, m.replied, m.repliedSameDay, m.medianReplyHours ?? '', m.inPipeline, m.won30, m.won60, m.won90, m.won, m.revenue]),
                ),
            }
          : null
      }
    >
      {!current ? (
        <Skeleton className="h-48 w-full" />
      ) : state.error || !data ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t('failed')}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('col.month')}</TableHead>
                  <TableHead className="text-right">{t('col.leads')}</TableHead>
                  <TableHead className="text-right">{t('col.replied')}</TableHead>
                  <TableHead className="text-right">{t('col.sameDay')}</TableHead>
                  <TableHead className="text-right">{t('col.replyHours')}</TableHead>
                  <TableHead className="text-right">{t('col.inPipeline')}</TableHead>
                  <TableHead className="text-right">{t('col.won30')}</TableHead>
                  <TableHead className="text-right">{t('col.won60')}</TableHead>
                  <TableHead className="text-right">{t('col.won90')}</TableHead>
                  <TableHead className="text-right">{t('col.revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.months.map((m) => (
                  <TableRow key={m.month}>
                    <TableCell className="font-medium">{monthLabel(m.month)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.leads.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {m.replied.toLocaleString()}
                      <div className="text-xs text-muted-foreground">{pct(percent(m.replied, m.leads))}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{pct(percent(m.repliedSameDay, m.leads))}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.medianReplyHours == null ? DASH : t('hours', { hours: m.medianReplyHours })}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.inPipeline.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{cell(m, m.won30, 30)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cell(m, m.won60, 60)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cell(m, m.won90, 90)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(m.revenue, data.currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>
        </>
      )}
    </ReportCard>
  )
}

function pct(v: number | null) {
  return v == null ? DASH : `${v}%`
}
