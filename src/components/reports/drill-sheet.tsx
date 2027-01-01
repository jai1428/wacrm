'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Download, MessageSquare } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Skeleton } from '@/components/dashboard/skeleton'
import { useLeadSourceLabel } from '@/components/leads/lead-panel'
import { createClient } from '@/lib/supabase/client'
import { formatCurrency } from '@/lib/currency'
import { browserTimeZone } from '@/lib/dashboard/overview'
import type { Period } from '@/lib/reports/period'
import { parseDrill, toCsv, type DrillRequest, type DrillResult, type DrillRow } from '@/lib/reports/report'
import { usePeriodLabel } from './period-picker'
import { downloadCsv } from './use-report'

/** The exact contacts or deals behind a number on the Reports page. */
export function DrillSheet({ request, period, onClose }: { request: DrillRequest | null; period: Period; onClose: () => void }) {
  const t = useTranslations('Reports.drill')
  const periodLabel = usePeriodLabel()
  const key = request ? `${request.kind}:${request.key ?? ''}:${request.user ?? ''}:${period.from}:${period.to}` : ''
  const [state, setState] = useState<{ key: string; data: DrillResult | null; error: boolean }>({ key: '', data: null, error: false })

  useEffect(() => {
    if (!request) return
    let cancelled = false
    createClient()
      .rpc('report_drill', {
        p_kind: request.kind,
        p_from: period.from,
        p_to: period.to,
        p_tz: browserTimeZone(),
        p_key: request.key ?? null,
        p_user: request.user ?? null,
      })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[reports] drill failed:', error)
        setState({ key, data: error ? null : parseDrill(data), error: !!error })
      })
    return () => {
      cancelled = true
    }
    // key carries the request and the period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const current = state.key === key
  const data = current ? state.data : null
  // "Now" lists ignore the period; everything else is for the period.
  const isNow = request?.kind === 'untouched' || request?.kind === 'overdue'

  return (
    <Sheet open={!!request} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
        <SheetHeader className="border-b border-border">
          <SheetTitle>{request?.title}</SheetTitle>
          <SheetDescription>
            {isNow ? t('asOfNow') : periodLabel(period)}
            {data ? ` · ${data.total > data.rows.length ? t('showing', { shown: data.rows.length, total: data.total }) : t('count', { count: data.total })}` : ''}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!current ? (
            <div className="space-y-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : state.error || !data ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t('failed')}</p>
          ) : data.rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t('empty')}</p>
          ) : (
            <DrillTable data={data} kind={request?.kind} filename={`${request?.kind ?? 'list'}-${period.from}-to-${period.to}.csv`} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function DrillTable({ data, kind, filename }: { data: DrillResult; kind?: string; filename: string }) {
  const t = useTranslations('Reports.drill')
  const format = useFormatter()
  const sourceLabel = useLeadSourceLabel()
  const when = (iso?: string | null) => (iso ? format.dateTime(new Date(iso), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—')
  const deals = data.kind === 'deals'
  const overdue = kind === 'overdue'

  const csv = () =>
    deals
      ? toCsv(
          [t('col.deal'), t('col.value'), t('col.currency'), t('col.closed'), t('col.contact'), t('col.phone'), t('col.source'), t('col.owner')],
          data.rows.map((r) => [r.title ?? '', r.value ?? '', r.currency ?? '', r.closedAt ?? '', r.name ?? '', r.phone ?? '', r.source ? sourceLabel(r.source) : '', r.agent ?? '']),
        )
      : toCsv(
          [t('col.contact'), t('col.phone'), t('col.source'), t('col.created'), t('col.firstReply'), t('col.followUp'), t('col.outcome'), t('col.owner')],
          data.rows.map((r) => [
            r.name ?? '', r.phone ?? '', sourceLabel(r.source), r.createdAt ?? '', r.firstTouchedAt ?? '', r.nextFollowUpAt ?? '', r.disposition ?? '', r.agent ?? '',
          ]),
        )

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => downloadCsv(filename, csv())}>
          <Download className="mr-1.5 size-4" aria-hidden />
          {t('csv')}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{deals ? t('col.deal') : t('col.contact')}</TableHead>
            {deals ? <TableHead className="text-right">{t('col.value')}</TableHead> : <TableHead>{t('col.source')}</TableHead>}
            <TableHead>{deals ? t('col.closed') : overdue ? t('col.followUp') : t('col.created')}</TableHead>
            <TableHead>{t('col.owner')}</TableHead>
            <TableHead className="sr-only">{t('col.chat')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.rows.map((r, i) => (
            <Line key={r.dealId ?? r.contactId ?? i} r={r} deals={deals} overdue={overdue} when={when} sourceLabel={sourceLabel} />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function Line({
  r,
  deals,
  overdue,
  when,
  sourceLabel,
}: {
  r: DrillRow
  deals: boolean
  overdue: boolean
  when: (iso?: string | null) => string
  sourceLabel: (s: string | null | undefined) => string
}) {
  const t = useTranslations('Reports.drill')
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium text-foreground">{deals ? r.title || t('untitled') : r.name || r.phone || t('unnamed')}</div>
        <div className="text-xs text-muted-foreground">
          {deals ? r.name || r.phone || '' : r.name ? r.phone : ''}
          {!deals && r.disposition ? ` · ${r.disposition}` : ''}
        </div>
      </TableCell>
      {deals ? (
        <TableCell className="text-right tabular-nums">{formatCurrency(r.value ?? 0, r.currency ?? undefined)}</TableCell>
      ) : (
        <TableCell className="text-muted-foreground">{sourceLabel(r.source)}</TableCell>
      )}
      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
        {deals ? when(r.closedAt) : overdue ? when(r.nextFollowUpAt) : when(r.createdAt)}
      </TableCell>
      <TableCell className="text-muted-foreground">{r.agent || t('nobody')}</TableCell>
      <TableCell className="text-right">
        {r.conversationId ? (
          <Link
            href={`/inbox?c=${r.conversationId}`}
            className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <MessageSquare className="size-3.5" aria-hidden />
            {t('openChat')}
          </Link>
        ) : null}
      </TableCell>
    </TableRow>
  )
}
