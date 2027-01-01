'use client'

import { useTranslations } from 'next-intl'

import { useFormatDuration } from '@/components/dashboard/use-format-duration'
import { formatCurrency } from '@/lib/currency'
import type { Period } from '@/lib/reports/period'
import { findTarget, memberConversion, parseTeamReport } from '@/lib/reports/report'
import { AttentionStat, DASH, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReportContext } from './report-context'
import { TargetProgress } from './targets'
import { useReport } from './use-report'

/** Agents and viewers: their own numbers for the period. */
export function MyReport({ period }: { period: Period }) {
  const t = useTranslations('Reports.mine')
  const formatDuration = useFormatDuration()
  const { drill, targets } = useReportContext()
  const { data, error, loading } = useReport('report_team', period, parseTeamReport)
  if (error) return <ReportError />
  if (loading || !data) return <ReportSkeleton />
  const me = data.members[0]
  if (!me) return <ReportError />
  const money = (v: number) => formatCurrency(v, data.currency)
  const conversion = memberConversion(me)
  const onTarget = me.medianMinutes != null && me.medianMinutes <= data.replyTargetMinutes

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AttentionStat
          label={t('overdue')}
          value={me.followUpsOverdue}
          onClick={me.followUpsOverdue ? () => drill({ kind: 'overdue', title: t('overdue') }) : undefined}
          tone="warn"
        />
        <AttentionStat
          label={t('untouched')}
          value={me.untouched}
          onClick={me.untouched ? () => drill({ kind: 'untouched', title: t('untouched') }) : undefined}
          tone="warn"
        />
        <AttentionStat label={t('openChats')} value={me.openChats} href="/inbox" />
        <AttentionStat label={t('followUpsDue')} value={me.followUpsDue} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard title={t('conversations.title')} description={t('conversations.description')}>
          <dl className="divide-y divide-border text-sm">
            <Line label={t('conversations.newChats')} value={me.newChats.toLocaleString()} />
            <Line label={t('conversations.replies')} value={me.replies.toLocaleString()} />
            <Line
              label={t('conversations.replyTime')}
              value={me.medianMinutes == null ? DASH : formatDuration(me.medianMinutes)}
              note={
                me.medianMinutes == null
                  ? undefined
                  : onTarget
                    ? t('conversations.onTarget', { minutes: data.replyTargetMinutes })
                    : t('conversations.overTarget', { minutes: data.replyTargetMinutes })
              }
              tone={me.medianMinutes == null ? undefined : onTarget ? 'good' : 'bad'}
            />
            <Line label={t('conversations.calls')} value={me.calls.toLocaleString()} note={me.callMinutes ? t('conversations.callMinutes', { minutes: Math.round(me.callMinutes) }) : undefined} />
          </dl>
        </ReportCard>

        <ReportCard title={t('results.title')} description={t('results.description')}>
          <dl className="divide-y divide-border text-sm">
            <Line label={t('results.followUpsSet')} value={me.followUpsSet.toLocaleString()} />
            <Line label={t('results.outcomes')} value={me.outcomes.toLocaleString()} note={me.converted ? t('results.converted', { count: me.converted }) : undefined} />
            <Line label={t('results.dealsWon')} value={me.dealsWon.toLocaleString()} note={me.dealsLost ? t('results.lost', { count: me.dealsLost }) : undefined} />
            <Line label={t('results.wonValue')} value={money(me.wonValue)} />
            {findTarget(targets, 'deals_won', me.userId) || findTarget(targets, 'revenue', me.userId) ? (
              <div className="space-y-2 py-2">
                <p className="text-muted-foreground">{t('results.targets')}</p>
                {findTarget(targets, 'deals_won', me.userId) ? (
                  <div>
                    <p className="text-xs text-foreground">{t('results.dealsWon')}</p>
                    <TargetProgress actual={me.dealsWon} monthly={findTarget(targets, 'deals_won', me.userId)} />
                  </div>
                ) : null}
                {findTarget(targets, 'revenue', me.userId) ? (
                  <div>
                    <p className="text-xs text-foreground">{t('results.wonValue')}</p>
                    <TargetProgress actual={me.wonValue} monthly={findTarget(targets, 'revenue', me.userId)} format={money} />
                  </div>
                ) : null}
              </div>
            ) : null}
            <Line label={t('results.openValue')} value={money(me.openValue)} />
            <Line label={t('results.conversion')} value={conversion == null ? DASH : `${conversion}%`} />
          </dl>
        </ReportCard>
      </div>
    </div>
  )
}

function Line({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">
        <span className="font-medium tabular-nums text-foreground">{value}</span>
        {note ? (
          <span className={tone === 'good' ? 'ml-2 text-xs text-status-good' : tone === 'bad' ? 'ml-2 text-xs text-status-serious' : 'ml-2 text-xs text-muted-foreground'}>
            {note}
          </span>
        ) : null}
      </dd>
    </div>
  )
}
