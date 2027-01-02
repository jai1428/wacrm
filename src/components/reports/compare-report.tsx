'use client'

import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useFormatDuration } from '@/components/dashboard/use-format-duration'
import { useLeadSourceLabel } from '@/components/leads/lead-panel'
import { formatCurrency } from '@/lib/currency'
import { customPeriod, previousPeriod, sameLastYear, type Period } from '@/lib/reports/period'
import {
  changePct,
  costPer,
  pairRows,
  parseBusinessReport,
  parseTeamReport,
  percent,
  toCsv,
  type BusinessReport,
  type TeamReport,
} from '@/lib/reports/report'
import { cn } from '@/lib/utils'
import { usePeriodLabel } from './period-picker'
import { DASH, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReport } from './use-report'

export type Against = 'previous' | 'lastYear' | 'custom'
export const AGAINST: Against[] = ['previous', 'lastYear', 'custom']

/** Change between the two periods, green when it is better. */
function Delta({ a, b, lowerBetter = false }: { a: number | null; b: number | null; lowerBetter?: boolean }) {
  const pct = changePct(a, b)
  if (pct == null || pct === 0) return <span className="text-xs text-muted-foreground">{pct === 0 ? '0%' : DASH}</span>
  const up = pct > 0
  const good = lowerBetter ? !up : up
  const Icon = up ? ArrowUp : ArrowDown
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium tabular-nums', good ? 'text-status-good' : 'text-status-serious')}>
      <Icon className="size-3" aria-hidden />
      {Math.abs(pct)}%
    </span>
  )
}

/** Owners and admins: this period next to another one, with the change. */
export function CompareReport({
  period,
  today,
  against,
  custom,
  onChange,
}: {
  period: Period
  today: string
  /** Kept in the page address (vs, vsFrom, vsTo) so saved reports and links keep it. */
  against: Against
  custom: Period | null
  onChange: (against: Against, custom?: Period | null) => void
}) {
  const t = useTranslations('Reports.compare')
  const label = usePeriodLabel()
  const prev = previousPeriod(period)
  const [draft, setDraft] = useState<{ from: string; to: string }>(custom ?? prev)

  const other: Period =
    against === 'lastYear'
      ? { preset: 'custom', ...sameLastYear(period) }
      : against === 'custom' && custom
        ? custom
        : { preset: 'custom', ...prev }
  const validDraft = customPeriod(draft.from, draft.to, today)

  const a = useReport('report_business', period, parseBusinessReport)
  const b = useReport('report_business', other, parseBusinessReport)
  const ta = useReport('report_team', period, parseTeamReport)
  const tb = useReport('report_team', other, parseTeamReport)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <span className="font-medium text-foreground">{label(period)}</span>
        <span className="text-muted-foreground">{t('against')}</span>
        <Select value={against} onValueChange={(v) => onChange(v as Against, v === 'custom' ? custom : null)}>
          <SelectTrigger className="w-52" aria-label={t('againstLabel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="previous">{t('previous')}</SelectItem>
            <SelectItem value="lastYear">{t('lastYear')}</SelectItem>
            <SelectItem value="custom">{t('custom')}</SelectItem>
          </SelectContent>
        </Select>
        {against === 'custom' ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (validDraft) onChange('custom', validDraft)
            }}
          >
            <Input type="date" value={draft.from} max={today} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} aria-label={t('from')} className="w-40" />
            <Input type="date" value={draft.to} max={today} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} aria-label={t('to')} className="w-40" />
            <Button type="submit" size="sm" disabled={!validDraft}>
              {t('show')}
            </Button>
          </form>
        ) : null}
        <span className="text-muted-foreground tabular-nums">{label(other)}</span>
      </div>

      {a.error || b.error || ta.error || tb.error ? (
        <ReportError />
      ) : !a.data || !b.data || !ta.data || !tb.data ? (
        <ReportSkeleton />
      ) : (
        <CompareBody a={a.data} b={b.data} ta={ta.data} tb={tb.data} labelA={label(period)} labelB={label(other)} period={period} />
      )}
    </div>
  )
}

function CompareBody({
  a,
  b,
  ta,
  tb,
  labelA,
  labelB,
  period,
}: {
  a: BusinessReport
  b: BusinessReport
  ta: TeamReport
  tb: TeamReport
  labelA: string
  labelB: string
  period: Period
}) {
  const t = useTranslations('Reports.compare')
  const sourceLabel = useLeadSourceLabel()
  const formatDuration = useFormatDuration()
  const money = (v: number) => formatCurrency(v, a.currency)
  const adMoney = (v: number) => formatCurrency(v, a.adCurrency ?? a.currency)
  const inr = (v: number) => formatCurrency(v, 'INR')
  const ca = a.current
  const cb = b.current
  const pctTxt = (v: number | null) => (v == null ? DASH : `${v}%`)

  type Row = { label: string; a: number | null; b: number | null; show: (v: number | null) => ReactNode; lowerBetter?: boolean }
  const count = (v: number | null) => (v == null ? DASH : v.toLocaleString())
  const headline: Row[] = [
    { label: t('m.leads'), a: ca.leads, b: cb.leads, show: count },
    { label: t('m.replyRate'), a: percent(ca.replied, ca.leads), b: percent(cb.replied, cb.leads), show: pctTxt },
    { label: t('m.inPipeline'), a: ca.inPipeline, b: cb.inPipeline, show: count },
    { label: t('m.wonLeads'), a: ca.wonLeads, b: cb.wonLeads, show: count },
    { label: t('m.dealsWon'), a: ca.dealsWon, b: cb.dealsWon, show: count },
    { label: t('m.revenue'), a: ca.revenue, b: cb.revenue, show: (v) => (v == null ? DASH : money(v)) },
    { label: t('m.adSpend'), a: ca.adSpend, b: cb.adSpend, show: (v) => (v == null ? DASH : adMoney(v)), lowerBetter: true },
    { label: t('m.adLeads'), a: ca.adLeads, b: cb.adLeads, show: count },
    { label: t('m.costPerLead'), a: costPer(ca.adSpend, ca.adLeads), b: costPer(cb.adSpend, cb.adLeads), show: (v) => (v == null ? DASH : adMoney(v)), lowerBetter: true },
    { label: t('m.messageFees'), a: ca.messageFees, b: cb.messageFees, show: (v) => (v == null ? DASH : inr(v)), lowerBetter: true },
    { label: t('m.aiCredits'), a: ca.aiCredits, b: cb.aiCredits, show: count, lowerBetter: true },
  ]

  const sources = pairRows(a.bySource, b.bySource, (x) => x.source, (x) => x.leads)
  const campaigns = pairRows(a.byCampaign, b.byCampaign, (x) => x.key, (x) => x.spend + x.leads)
  const people = pairRows(ta.members, tb.members, (x) => x.userId, (x) => x.newChats + x.replies + x.dealsWon)
  const file = (name: string) => `${name}-${period.from}-to-${period.to}-compared.csv`

  const head = (
    <TableRow>
      <TableHead />
      <TableHead className="text-right">{labelA}</TableHead>
      <TableHead className="text-right">{labelB}</TableHead>
      <TableHead className="text-right">{t('change')}</TableHead>
    </TableRow>
  )

  return (
    <div className="space-y-4">
      <ReportCard
        title={t('headline')}
        description={t('headlineDescription')}
        csv={{
          filename: file('headline'),
          build: () => toCsv([t('metric'), labelA, labelB, t('change')], headline.map((r) => [r.label, r.a ?? '', r.b ?? '', changePct(r.a, r.b) ?? ''])),
        }}
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>{head}</TableHeader>
            <TableBody>
              {headline.map((r) => (
                <TableRow key={r.label}>
                  <TableCell className="font-medium">{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.show(r.a)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.show(r.b)}</TableCell>
                  <TableCell className="text-right">
                    <Delta a={r.a} b={r.b} lowerBetter={r.lowerBetter} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </ReportCard>

      <ReportCard
        title={t('sources')}
        csv={
          sources.length
            ? {
                filename: file('lead-sources'),
                build: () =>
                  toCsv(
                    [t('source'), `${t('leads')} ${labelA}`, `${t('leads')} ${labelB}`, `${t('dealsWon')} ${labelA}`, `${t('dealsWon')} ${labelB}`, `${t('revenue')} ${labelA}`, `${t('revenue')} ${labelB}`],
                    sources.map((r) => [sourceLabel(r.key === 'unknown' ? null : r.key), r.a?.leads ?? 0, r.b?.leads ?? 0, r.a?.dealsWon ?? 0, r.b?.dealsWon ?? 0, r.a?.revenue ?? 0, r.b?.revenue ?? 0]),
                  ),
              }
            : null
        }
      >
        {sources.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('nothing')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('source')}</TableHead>
                  <TableHead className="text-right">{t('leads')}</TableHead>
                  <TableHead className="text-right">{t('dealsWon')}</TableHead>
                  <TableHead className="text-right">{t('revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell className="font-medium">{sourceLabel(r.key === 'unknown' ? null : r.key)}</TableCell>
                    <Pair a={r.a?.leads ?? 0} b={r.b?.leads ?? 0} show={count} />
                    <Pair a={r.a?.dealsWon ?? 0} b={r.b?.dealsWon ?? 0} show={count} />
                    <Pair a={r.a?.revenue ?? 0} b={r.b?.revenue ?? 0} show={(v) => money(v ?? 0)} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </ReportCard>

      {campaigns.length ? (
        <ReportCard title={t('campaigns')}>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('campaign')}</TableHead>
                  <TableHead className="text-right">{t('spend')}</TableHead>
                  <TableHead className="text-right">{t('leads')}</TableHead>
                  <TableHead className="text-right">{t('costPerLead')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell className="max-w-64 truncate font-medium" title={(r.a ?? r.b)?.name}>
                      {(r.a ?? r.b)?.name}
                    </TableCell>
                    <Pair a={r.a?.spend ?? 0} b={r.b?.spend ?? 0} show={(v) => adMoney(v ?? 0)} lowerBetter />
                    <Pair a={r.a?.leads ?? 0} b={r.b?.leads ?? 0} show={count} />
                    <Pair
                      a={r.a ? costPer(r.a.spend, r.a.leads) : null}
                      b={r.b ? costPer(r.b.spend, r.b.leads) : null}
                      show={(v) => (v == null ? DASH : adMoney(v))}
                      lowerBetter
                    />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </ReportCard>
      ) : null}

      <ReportCard
        title={t('teammates')}
        csv={{
          filename: file('team'),
          build: () =>
            toCsv(
              [t('teammate'), `${t('newChats')} ${labelA}`, `${t('newChats')} ${labelB}`, `${t('replies')} ${labelA}`, `${t('replies')} ${labelB}`, `${t('replyTime')} ${labelA}`, `${t('replyTime')} ${labelB}`, `${t('dealsWon')} ${labelA}`, `${t('dealsWon')} ${labelB}`, `${t('wonValue')} ${labelA}`, `${t('wonValue')} ${labelB}`],
              people.map((r) => [
                (r.a ?? r.b)?.name ?? '', r.a?.newChats ?? 0, r.b?.newChats ?? 0, r.a?.replies ?? 0, r.b?.replies ?? 0,
                r.a?.medianMinutes ?? '', r.b?.medianMinutes ?? '', r.a?.dealsWon ?? 0, r.b?.dealsWon ?? 0, r.a?.wonValue ?? 0, r.b?.wonValue ?? 0,
              ]),
            ),
        }}
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('teammate')}</TableHead>
                <TableHead className="text-right">{t('newChats')}</TableHead>
                <TableHead className="text-right">{t('replies')}</TableHead>
                <TableHead className="text-right">{t('replyTime')}</TableHead>
                <TableHead className="text-right">{t('dealsWon')}</TableHead>
                <TableHead className="text-right">{t('wonValue')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="font-medium">{(r.a ?? r.b)?.name || t('unnamed')}</TableCell>
                  <Pair a={r.a?.newChats ?? 0} b={r.b?.newChats ?? 0} show={count} />
                  <Pair a={r.a?.replies ?? 0} b={r.b?.replies ?? 0} show={count} />
                  <Pair
                    a={r.a?.medianMinutes ?? null}
                    b={r.b?.medianMinutes ?? null}
                    show={(v) => (v == null ? DASH : formatDuration(v))}
                    lowerBetter
                  />
                  <Pair a={r.a?.dealsWon ?? 0} b={r.b?.dealsWon ?? 0} show={count} />
                  <Pair a={r.a?.wonValue ?? 0} b={r.b?.wonValue ?? 0} show={(v) => money(v ?? 0)} />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t('teamNote')}</p>
      </ReportCard>
    </div>
  )
}

/** One cell: this period, the other period below it, and the change. */
function Pair({ a, b, show, lowerBetter }: { a: number | null; b: number | null; show: (v: number | null) => ReactNode; lowerBetter?: boolean }) {
  return (
    <TableCell className="text-right tabular-nums">
      <div className="text-foreground">{show(a)}</div>
      <div className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
        <span>{show(b)}</span>
        <Delta a={a} b={b} lowerBetter={lowerBetter} />
      </div>
    </TableCell>
  )
}
