'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { History, Info } from 'lucide-react'

import { createClient } from '@/lib/supabase/client'
import { browserTimeZone } from '@/lib/dashboard/overview'
import { presetPeriod, todayIn, type Period } from '@/lib/reports/period'
import { formatMoney } from '@/lib/reports/digest'
import { toCsv } from '@/lib/reports/report'
import {
  MIN_DELIVERED,
  averages,
  compareGroups,
  parsePerformance,
  scoreTemplates,
  type Grade,
  type GroupBy,
  type ScoredTemplate,
  type TemplatePerformanceData,
} from '@/lib/templates/performance'
import { cn } from '@/lib/utils'
import { PeriodPicker } from '@/components/reports/period-picker'
import { ReportCard, ReportError, ReportSkeleton } from '@/components/reports/report-parts'
import { SendTimeInsights } from '@/components/templates/send-time-insights'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

type LoadState = { key: string; data: TemplatePerformanceData | null; error: boolean }

/** Loads template_performance for a period; a newer period wins. */
export function useTemplatePerformance(from: string, to: string, enabled = true) {
  const key = `${from}:${to}`
  const [state, setState] = useState<LoadState>({ key: '', data: null, error: false })
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    createClient()
      .rpc('template_performance', { p_from: from, p_to: to, p_tz: browserTimeZone() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.error('[templates] template_performance failed:', error)
          setState({ key, data: null, error: true })
          return
        }
        setState({ key, data: parsePerformance(data), error: false })
      })
    return () => {
      cancelled = true
    }
  }, [key, from, to, enabled])
  const current = state.key === key
  return { data: current ? state.data : null, error: current && state.error, loading: !current }
}

export const GRADE_STYLE: Record<Grade, string> = {
  excellent: 'border-status-good/30 bg-status-good/10 text-status-good',
  good: 'border-primary/30 bg-primary/10 text-primary',
  fair: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
  poor: 'border-status-critical/30 bg-status-critical/10 text-status-critical',
}

const QUALITY_STYLE: Record<string, string> = {
  GREEN: 'bg-status-good',
  YELLOW: 'bg-status-warning',
  RED: 'bg-status-critical',
}

function qualityKey(q: string | null): 'quality.GREEN' | 'quality.YELLOW' | 'quality.RED' | 'quality.none' {
  return q === 'GREEN' || q === 'YELLOW' || q === 'RED' ? `quality.${q}` : 'quality.none'
}

export function ScoreBadge({ t }: { t: Pick<ScoredTemplate, 'score' | 'grade'> }) {
  const tr = useTranslations('TemplateStats')
  if (t.score === null || t.grade === null) {
    return <span className="text-xs text-muted-foreground">{tr('notEnough')}</span>
  }
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums', GRADE_STYLE[t.grade])}
      title={tr(`grade.${t.grade}`)}
    >
      {t.score}
      <span className="font-normal">/100</span>
    </span>
  )
}

const GROUPS: GroupBy[] = ['category', 'kind', 'buttons', 'language', 'length']

export function TemplatePerformance() {
  const t = useTranslations('TemplateStats')
  const locale = useLocale()
  const today = todayIn()
  const [period, setPeriod] = useState<Period>(() => presetPeriod('30d', today))
  const [groupBy, setGroupBy] = useState<GroupBy>('category')
  const [history, setHistory] = useState<ScoredTemplate | null>(null)
  const { data, error, loading } = useTemplatePerformance(period.from, period.to)

  const scored = useMemo(() => (data ? scoreTemplates(data.templates) : []), [data])
  const groups = useMemo(() => compareGroups(scored, groupBy), [scored, groupBy])
  const avg = useMemo(() => (data ? averages(data.templates) : null), [data])
  const showCost = data?.showCost ?? false

  const pct = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale])
  const num = useMemo(() => new Intl.NumberFormat(locale), [locale])
  const reached = scored.some((x) => x.delivered > 0)
  const money = (v: number | null) => (v === null ? '–' : formatMoney(v, 'INR'))
  const rate = (v: number | null) => (v === null ? '–' : pct.format(v))

  const totals = useMemo(() => {
    const sum = (f: (x: ScoredTemplate) => number) => scored.reduce((a, x) => a + f(x), 0)
    const costed = scored.filter((x) => x.costInr !== null)
    return {
      templates: scored.length,
      sent: sum((x) => x.sent),
      delivered: sum((x) => x.delivered),
      failed: sum((x) => x.failed),
      cost: costed.length ? costed.reduce((a, x) => a + (x.costInr ?? 0), 0) : null,
    }
  }, [scored])

  const groupLabel = (key: string) => {
    if (groupBy === 'language') return key === 'unknown' ? t('unknownLanguage') : key
    if (key === 'unknown') return t('unknown')
    if (groupBy === 'category') return categoryLabel(t, key)
    return t(`group.${groupBy}.${key}` as 'group.kind.text')
  }

  const csv = () =>
    toCsv(
      [
        t('col.rank'), t('col.template'), t('col.language'), t('col.category'), t('col.score'), t('col.sent'), t('col.failed'),
        t('col.delivered'), t('col.read'), t('col.replied'), t('col.clicked'), t('col.optOuts'), t('col.converted'),
        ...(showCost ? [t('col.costInr'), t('col.costPerReplyInr')] : []),
      ],
      scored.map((x) => [
        x.rank ?? '', x.name, x.language ?? '', x.category ?? '', x.score ?? '', x.sent, x.failed, x.delivered, x.read,
        x.replied, x.hasQuickReplies ? x.clicked : '', x.optOuts, x.converted,
        ...(showCost ? [x.costInr ?? '', x.costPerReply === null ? '' : Math.round(x.costPerReply * 100) / 100] : []),
      ]),
    )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={period} today={today} onChange={setPeriod} />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5" aria-hidden />
          {t('basis')}
        </p>
      </div>

      {loading ? (
        <ReportSkeleton />
      ) : error || !data ? (
        <ReportError />
      ) : scored.length === 0 ? (
        <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
            <Tile label={t('tile.templates')} value={num.format(totals.templates)} />
            <Tile
              label={t('tile.delivered')}
              value={num.format(totals.delivered)}
              hint={[t('tile.ofSent', { sent: num.format(totals.sent) }), totals.failed > 0 ? t('failedCount', { count: totals.failed }) : null].filter(Boolean).join(', ')}
            />
            <Tile label={t('tile.readRate')} value={rate(reached ? avg?.read ?? 0 : null)} />
            <Tile label={t('tile.replyRate')} value={rate(reached ? avg?.reply ?? 0 : null)} />
            <Tile label={t('tile.conversionRate')} value={rate(reached ? avg?.conversion ?? 0 : null)} />
            {showCost ? <Tile label={t('tile.cost')} value={money(totals.cost)} /> : <Tile label={t('tile.optOutRate')} value={rate(reached ? avg?.optOut ?? 0 : null)} />}
          </div>

          <ReportCard
            title={t('ranking.title')}
            description={t('ranking.description', { min: MIN_DELIVERED })}
            csv={{ filename: `template-performance-${period.from}-to-${period.to}.csv`, build: csv }}
          >
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">{t('col.rank')}</TableHead>
                    <TableHead>{t('col.template')}</TableHead>
                    <TableHead>{t('col.score')}</TableHead>
                    <TableHead className="text-right">{t('col.sent')}</TableHead>
                    <TableHead className="text-right">{t('col.deliveredPct')}</TableHead>
                    <TableHead className="text-right">{t('col.readPct')}</TableHead>
                    <TableHead className="text-right">{t('col.repliedPct')}</TableHead>
                    <TableHead className="text-right">{t('col.clickedPct')}</TableHead>
                    <TableHead className="text-right">{t('col.convertedPct')}</TableHead>
                    <TableHead className="text-right">{t('col.optOuts')}</TableHead>
                    {showCost ? <TableHead className="text-right">{t('col.cost')}</TableHead> : null}
                    {showCost ? <TableHead className="text-right">{t('col.costPerReply')}</TableHead> : null}
                    <TableHead className="w-10"><span className="sr-only">{t('history.open')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scored.map((x) => (
                    <TableRow key={x.key}>
                      <TableCell className="tabular-nums text-muted-foreground">{x.rank ?? '–'}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {x.quality ? (
                            <span
                              className={cn('size-2 shrink-0 rounded-full', QUALITY_STYLE[x.quality] ?? 'bg-muted-foreground')}
                              title={t('qualityNow', { quality: t(qualityKey(x.quality)) })}
                            />
                          ) : null}
                          <span className="font-medium">{x.name}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {[
                            x.language ?? t('unknownLanguage'),
                            x.category ? categoryLabel(t, x.category) : null,
                            t(`group.kind.${x.kind}` as 'group.kind.text'),
                            x.status && x.status !== 'APPROVED' ? x.status.toLowerCase() : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      </TableCell>
                      <TableCell><ScoreBadge t={x} /></TableCell>
                      <TableCell className="text-right tabular-nums">{num.format(x.sent)}</TableCell>
                      <TableCell className={cn('text-right tabular-nums', x.sent > 0 && x.rates.delivery < 0.85 && 'text-status-serious')}>
                        {rate(x.sent > 0 ? x.rates.delivery : null)}
                        {x.failed > 0 ? <div className="text-[11px] text-muted-foreground">{t('failedCount', { count: x.failed })}</div> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{rate(x.delivered > 0 ? x.rates.read : null)}</TableCell>
                      <TableCell className="text-right tabular-nums">{rate(x.delivered > 0 ? x.rates.reply : null)}</TableCell>
                      <TableCell className="text-right tabular-nums">{rate(x.delivered > 0 ? x.rates.click : null)}</TableCell>
                      <TableCell className="text-right tabular-nums">{rate(x.delivered > 0 ? x.rates.conversion : null)}</TableCell>
                      <TableCell className={cn('text-right tabular-nums', x.delivered > 0 && x.rates.optOut >= 0.02 && 'text-status-critical')}>
                        {num.format(x.optOuts)}
                      </TableCell>
                      {showCost ? <TableCell className="text-right tabular-nums">{money(x.costInr)}</TableCell> : null}
                      {showCost ? <TableCell className="text-right tabular-nums">{money(x.costPerReply)}</TableCell> : null}
                      <TableCell>
                        {x.templateId ? (
                          <Button variant="ghost" size="icon" className="size-8" onClick={() => setHistory(x)} aria-label={t('history.openFor', { name: x.name })}>
                            <History className="size-4" aria-hidden />
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <details className="mt-3 text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none">{t('how.title')}</summary>
              <ul className="mt-2 list-disc space-y-1 ps-5">
                <li>{t('how.score')}</li>
                <li>{t('how.replies')}</li>
                <li>{t('how.clicks')}</li>
                <li>{t('how.conversions')}</li>
                <li>{t('how.optOuts')}</li>
                {showCost ? <li>{t('how.cost')}</li> : null}
                <li>{t('how.small', { min: MIN_DELIVERED })}</li>
              </ul>
            </details>
          </ReportCard>

          <ReportCard
            title={t('compare.title')}
            description={t('compare.description')}
            action={
              <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
                <SelectTrigger className="w-44" aria-label={t('compare.by')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GROUPS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {t(`compare.${g}` as 'compare.category')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            csv={{
              filename: `template-comparison-${groupBy}-${period.from}-to-${period.to}.csv`,
              build: () =>
                toCsv(
                  [t(`compare.${groupBy}` as 'compare.category'), t('col.templates'), t('col.sent'), t('col.delivered'), t('col.readPct'), t('col.repliedPct'), t('col.convertedPct'), t('col.optOutPct'), ...(showCost ? [t('col.costPerReplyInr')] : [])],
                  groups.map((g) => [
                    groupLabel(g.key), g.templates, g.sent, g.delivered, Math.round(g.readRate * 1000) / 10, Math.round(g.replyRate * 1000) / 10,
                    Math.round(g.conversionRate * 1000) / 10, Math.round(g.optOutRate * 1000) / 10,
                    ...(showCost ? [g.costPerReply === null ? '' : Math.round(g.costPerReply * 100) / 100] : []),
                  ]),
                ),
            }}
          >
            <CompareTable groups={groups} label={groupLabel} rate={rate} num={num} money={showCost ? money : null} />
          </ReportCard>
        </>
      )}

      <SendTimeInsights />

      <QualityHistory template={history} onClose={() => setHistory(null)} />
    </div>
  )
}

function categoryLabel(t: ReturnType<typeof useTranslations<'TemplateStats'>>, c: string): string {
  const k = c.toLowerCase()
  if (k === 'marketing' || k === 'utility') return t(`group.category.${k}`)
  return k.startsWith('auth') ? t('group.category.otp') : c
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function CompareTable({
  groups,
  label,
  rate,
  num,
  money,
}: {
  groups: ReturnType<typeof compareGroups>
  label: (k: string) => string
  rate: (v: number | null) => string
  num: Intl.NumberFormat
  money: ((v: number | null) => string) | null
}) {
  const t = useTranslations('TemplateStats')
  const best = groups.filter((g) => g.delivered >= MIN_DELIVERED).reduce<string | null>(
    (b, g, _i, all) => (b === null || g.replyRate > (all.find((x) => x.key === b)?.replyRate ?? 0) ? g.key : b),
    null,
  )
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('compare.group')}</TableHead>
            <TableHead className="text-right">{t('col.templates')}</TableHead>
            <TableHead className="text-right">{t('col.delivered')}</TableHead>
            <TableHead className="text-right">{t('col.readPct')}</TableHead>
            <TableHead className="text-right">{t('col.repliedPct')}</TableHead>
            <TableHead className="text-right">{t('col.convertedPct')}</TableHead>
            <TableHead className="text-right">{t('col.optOutPct')}</TableHead>
            {money ? <TableHead className="text-right">{t('col.costPerReply')}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((g) => (
            <TableRow key={g.key}>
              <TableCell className="font-medium">
                {label(g.key)}
                {best === g.key && groups.length > 1 ? (
                  <span className="ms-2 rounded-full border border-status-good/30 bg-status-good/10 px-2 py-0.5 text-[11px] font-normal text-status-good">
                    {t('compare.mostReplies')}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="text-right tabular-nums">{num.format(g.templates)}</TableCell>
              <TableCell className="text-right tabular-nums">{num.format(g.delivered)}</TableCell>
              <TableCell className="text-right tabular-nums">{rate(g.delivered ? g.readRate : null)}</TableCell>
              <TableCell className="text-right tabular-nums">{rate(g.delivered ? g.replyRate : null)}</TableCell>
              <TableCell className="text-right tabular-nums">{rate(g.delivered ? g.conversionRate : null)}</TableCell>
              <TableCell className="text-right tabular-nums">{rate(g.delivered ? g.optOutRate : null)}</TableCell>
              {money ? <TableCell className="text-right tabular-nums">{money(g.costPerReply)}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

interface HistoryRow {
  id: number
  quality: string | null
  status: string | null
  changed_at: string
}

function QualityHistory({ template, onClose }: { template: ScoredTemplate | null; onClose: () => void }) {
  const t = useTranslations('TemplateStats')
  const locale = useLocale()
  const id = template?.templateId ?? null
  const [state, setState] = useState<{ id: string | null; rows: HistoryRow[] | null; error: boolean }>({ id: null, rows: null, error: false })

  useEffect(() => {
    if (!id) return
    let cancelled = false
    createClient()
      .from('template_quality_history')
      .select('id, quality, status, changed_at')
      .eq('template_id', id)
      .order('changed_at', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (cancelled) return
        setState({ id, rows: (data as HistoryRow[] | null) ?? [], error: Boolean(error) })
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const rows = state.id === id ? state.rows : null

  return (
    <Dialog open={template !== null} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('history.title', { name: template?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('history.description')}</DialogDescription>
        </DialogHeader>
        {rows === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('history.loading')}</p>
        ) : state.error ? (
          <ReportError />
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('history.empty')}</p>
        ) : (
          <ol className="max-h-80 space-y-2 overflow-y-auto">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className={cn('size-2 rounded-full', r.quality ? QUALITY_STYLE[r.quality] ?? 'bg-muted-foreground' : 'bg-muted')} />
                  {t(qualityKey(r.quality))}
                  {r.status ? <span className="text-xs text-muted-foreground">{r.status.toLowerCase()}</span> : null}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">{when.format(new Date(r.changed_at))}</span>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  )
}
