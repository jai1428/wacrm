'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'

import { BarChart } from '@/components/tremor/bar-chart'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatCompactNumber, formatCurrency } from '@/lib/currency'
import type { Period } from '@/lib/reports/period'
import { TREND_METRICS, parseTrend, peak, type TrendMetric } from '@/lib/reports/report'
import { ReportCard } from './report-parts'
import { useReport } from './use-report'

const MONEY: TrendMetric[] = ['revenue', 'adSpend']

/** One metric per day (per week for long periods), owners and admins. */
export function TrendCard({ period, adCurrency }: { period: Period; adCurrency: string | null }) {
  const t = useTranslations('Reports.trend')
  const format = useFormatter()
  const [metric, setMetric] = useState<TrendMetric>('leads')
  const { data, error, loading } = useReport('report_trend', period, parseTrend)

  const currency = metric === 'adSpend' ? (adCurrency ?? data?.currency) : data?.currency
  const money = MONEY.includes(metric)
  const fmt = (v: number) => (money ? formatCurrency(v, currency) : formatCompactNumber(v))
  const label = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`)
    const s = format.dateTime(d, { day: 'numeric', month: 'short', timeZone: 'UTC' })
    return data?.unit === 'week' ? t('weekOf', { date: s }) : s
  }
  const series = t(`metric.${metric}`)
  const chart = (data?.points ?? []).map((p) => ({ t: label(p.t), [series]: p[metric] }))
  const top = data ? peak(data.points, metric) : null
  const total = (data?.points ?? []).reduce((a, p) => a + p[metric], 0)

  return (
    <ReportCard
      title={t('title')}
      description={data?.unit === 'week' ? t('descriptionWeek') : t('descriptionDay')}
      action={
        <Select value={metric} onValueChange={(v) => setMetric(v as TrendMetric)}>
          <SelectTrigger className="w-44" aria-label={t('metricLabel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TREND_METRICS.map((m) => (
              <SelectItem key={m} value={m}>
                {t(`metric.${m}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    >
      {error ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('failed')}</p>
      ) : loading || !data ? (
        <Skeleton className="h-[220px] w-full" />
      ) : total === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{t('empty', { metric: series })}</p>
      ) : (
        <>
          <BarChart
            data={chart}
            index="t"
            categories={[series]}
            colors={['violet']}
            valueFormatter={fmt}
            showLegend={false}
            yAxisWidth={money ? 72 : 44}
            className="h-[220px]"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            {t('summary', { total: fmt(total), metric: series })}
            {top ? ` ${data.unit === 'week' ? t('peakWeek', { date: label(top.t), value: fmt(top[metric]) }) : t('peakDay', { date: label(top.t), value: fmt(top[metric]) })}` : ''}
          </p>
        </>
      )}
    </ReportCard>
  )
}
