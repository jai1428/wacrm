'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Clock } from 'lucide-react'

import { createClient } from '@/lib/supabase/client'
import { browserTimeZone } from '@/lib/dashboard/overview'
import {
  frequencyAdvice,
  kindStats,
  localDowHour,
  nowAdvice,
  parseSendTime,
  timeAdvice,
  type SendTimeData,
  type SendWindow,
} from '@/lib/templates/send-time'
import { cn } from '@/lib/utils'
import { ReportCard, ReportError, ReportSkeleton } from '@/components/reports/report-parts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const DAYS = 90

type LoadState = { data: SendTimeData | null; error: boolean; loading: boolean }

export function useSendTimeInsights(enabled = true): LoadState {
  const [state, setState] = useState<LoadState>({ data: null, error: false, loading: true })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    createClient()
      .rpc('send_time_insights', { p_days: DAYS, p_tz: browserTimeZone() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[templates] send_time_insights failed:', error)
        setState({ data: error ? null : parseSendTime(data), error: Boolean(error), loading: false })
      })
    return () => {
      cancelled = true
    }
  }, [enabled])
  return state
}

/** Weekday and hour names in the viewer's language. */
function useNames() {
  const locale = useLocale()
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
    const longDay = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
    const hour = new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' })
    const at = (dow: number, h = 0) => new Date(Date.UTC(2024, 0, dow, h)) // 1 Jan 2024 was a Monday
    return {
      day: (dow: number) => day.format(at(dow)),
      longDay: (dow: number) => longDay.format(at(dow)),
      hour: (h: number) => hour.format(at(1, h % 24)),
      window: (w: Pick<SendWindow, 'dow' | 'hour'>) => `${longDay.format(at(w.dow))} ${hour.format(at(1, w.hour))}–${hour.format(at(1, (w.hour + 2) % 24))}`,
    }
  }, [locale])
}

export function SendTimeInsights() {
  const t = useTranslations('SendTime')
  const locale = useLocale()
  const names = useNames()
  const { data, error, loading } = useSendTimeInsights()
  const advice = useMemo(() => (data ? timeAdvice(data.slots) : null), [data])
  const freq = useMemo(() => (data ? frequencyAdvice(data.frequency) : null), [data])
  const kinds = useMemo(() => (data ? kindStats(data.kinds) : null), [data])
  const pct = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale])
  const num = useMemo(() => new Intl.NumberFormat(locale), [locale])

  if (loading) return <ReportSkeleton />
  if (error || !data || !advice || !freq || !kinds) return <ReportError />

  const kindLabel = (header: string, quick: boolean) => {
    const base = ['image', 'video', 'document', 'text'].includes(header) ? t(`kind.${header}` as 'kind.image') : t('kind.none')
    return quick ? t('kind.withQuickReplies', { kind: base }) : base
  }

  return (
    <div className="space-y-4">
      <ReportCard
        title={t('time.title')}
        description={
          advice.basis === 'replies'
            ? t('time.basisReplies', { days: data.days })
            : advice.basis === 'activity'
              ? t('time.basisActivity', { days: data.days })
              : t('time.basisNone')
        }
      >
        {advice.basis === 'none' ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('time.notEnough')}</p>
        ) : (
          <div className="space-y-4">
            {advice.windows.length > 0 ? (
              <ol className="grid gap-2 sm:grid-cols-3">
                {advice.windows.map((w, i) => (
                  <li key={`${w.dow}-${w.hour}`} className={cn('rounded-lg border p-3', i === 0 ? 'border-primary/40 bg-primary/5' : 'border-border')}>
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <Clock className="size-3.5 text-primary" aria-hidden />
                      {names.window(w)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {advice.basis === 'replies' ? t('time.liftReplies', { times: w.lift }) : t('time.liftActivity', { times: w.lift })}
                    </p>
                  </li>
                ))}
              </ol>
            ) : null}
            <p className="text-sm text-muted-foreground">
              {t('time.bestDaysHours', {
                days: advice.bestDays.map(names.longDay).join(', ') || '–',
                hours: advice.bestHours.map((h) => names.hour(h)).join(', ') || '–',
              })}
            </p>
            <Heatmap grid={advice.grid} names={names} label={advice.basis === 'replies' ? t('time.heatReplies') : t('time.heatActivity')} />
          </div>
        )}
      </ReportCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportCard title={t('freq.title')} description={t('freq.description')}>
          {freq.rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('freq.empty')}</p>
          ) : (
            <>
              <p className={cn('mb-3 rounded-lg border px-3 py-2 text-sm', freq.limit ? 'border-status-warning/30 bg-status-warning/10' : 'border-border')}>
                {freq.limit ? t('freq.limit', { count: freq.limit }) : t('freq.noLimit')}
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('freq.col.already')}</TableHead>
                    <TableHead className="text-right">{t('freq.col.sent')}</TableHead>
                    <TableHead className="text-right">{t('freq.col.replied')}</TableHead>
                    <TableHead className="text-right">{t('freq.col.optOuts')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {freq.rows.map((r) => (
                    <TableRow key={r.bucket}>
                      <TableCell>{t(`freq.bucket.${r.bucket === '2-3' ? 'b2' : r.bucket === '4-6' ? 'b4' : r.bucket === '7+' ? 'b7' : `b${r.bucket}`}` as 'freq.bucket.b0')}</TableCell>
                      <TableCell className="text-right tabular-nums">{num.format(r.sent)}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.delivered ? pct.format(r.replyRate) : '–'}</TableCell>
                      <TableCell className={cn('text-right tabular-nums', freq.limit !== null && r.optOutRate >= Math.max(freq.baseline * 2, freq.baseline + 0.01) && 'text-status-critical')}>
                        {r.sent ? pct.format(r.optOutRate) : '–'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </ReportCard>

        <ReportCard title={t('kinds.title')} description={t('kinds.description')}>
          {kinds.list.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('kinds.empty')}</p>
          ) : (
            <>
              {kinds.best ? (
                <p className="mb-3 rounded-lg border border-status-good/30 bg-status-good/10 px-3 py-2 text-sm">
                  {t('kinds.best', { kind: kindLabel(kinds.best.header, kinds.best.quickReplies) })}
                </p>
              ) : null}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('kinds.col.type')}</TableHead>
                    <TableHead className="text-right">{t('kinds.col.delivered')}</TableHead>
                    <TableHead className="text-right">{t('kinds.col.replied')}</TableHead>
                    <TableHead className="text-right">{t('kinds.col.conversations')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {kinds.list.map((k) => (
                    <TableRow key={`${k.header}-${k.quickReplies}`}>
                      <TableCell>{kindLabel(k.header, k.quickReplies)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num.format(k.delivered)}</TableCell>
                      <TableCell className="text-right tabular-nums">{k.delivered ? pct.format(k.replyRate) : '–'}</TableCell>
                      <TableCell className="text-right tabular-nums">{k.delivered ? pct.format(k.conversationRate) : '–'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </ReportCard>
      </div>
    </div>
  )
}

function Heatmap({
  grid,
  names,
  label,
}: {
  grid: { dow: number; hour: number; value: number }[]
  names: ReturnType<typeof useNames>
  label: string
}) {
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-xs text-muted-foreground">{label}</p>
      <div className="inline-grid min-w-full gap-[2px]" style={{ gridTemplateColumns: 'auto repeat(24, minmax(14px, 1fr))' }} role="img" aria-label={label}>
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="text-center text-[10px] text-muted-foreground">
            {h % 3 === 0 ? names.hour(h) : ''}
          </span>
        ))}
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <Row key={d} dow={d} grid={grid} names={names} />
        ))}
      </div>
    </div>
  )
}

function Row({ dow, grid, names }: { dow: number; grid: { dow: number; hour: number; value: number }[]; names: ReturnType<typeof useNames> }) {
  return (
    <>
      <span className="pe-2 text-xs text-muted-foreground">{names.day(dow)}</span>
      {Array.from({ length: 24 }, (_, h) => {
        const v = grid.find((g) => g.dow === dow && g.hour === h)?.value ?? 0
        return (
          <span
            key={h}
            className="h-4 rounded-[3px] bg-primary"
            style={{ opacity: v === 0 ? 0.06 : 0.15 + 0.85 * v }}
            title={`${names.day(dow)} ${names.hour(h)}`}
          />
        )
      })}
    </>
  )
}

/** A one-line suggestion for the broadcast send step. */
export function BroadcastTimeHint() {
  const t = useTranslations('SendTime')
  const names = useNames()
  const { data } = useSendTimeInsights()
  const advice = useMemo(() => (data ? timeAdvice(data.slots) : null), [data])
  const freq = useMemo(() => (data ? frequencyAdvice(data.frequency) : null), [data])
  if (!data || !advice || advice.basis === 'none') return null
  const now = localDowHour(data.timeZone)
  const kind = nowAdvice(advice, now.dow, now.hour)
  const best = advice.windows.slice(0, 2).map(names.window).join(t('hint.or'))
  return (
    <div className="space-y-1 rounded-xl border border-border bg-card p-3 text-sm">
      <p className="flex items-center gap-1.5 font-medium">
        <Clock className="size-4 text-primary" aria-hidden />
        {kind === 'good' ? t('hint.good') : kind === 'quiet' ? t('hint.quiet') : t('hint.ok')}
      </p>
      {best && kind !== 'good' ? <p className="text-muted-foreground">{t('hint.best', { when: best })}</p> : null}
      {freq?.limit ? <p className="text-muted-foreground">{t('hint.frequency', { count: freq.limit })}</p> : null}
    </div>
  )
}
