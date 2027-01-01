'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useFormatDuration } from '@/components/dashboard/use-format-duration'
import { formatCurrency } from '@/lib/currency'
import type { Period } from '@/lib/reports/period'
import {
  findTarget,
  memberConversion,
  parseTeamReport,
  sortMembers,
  teamTotals,
  toCsv,
  type MemberRow,
  type MemberSort,
  type TeamReport as Report,
} from '@/lib/reports/report'
import { cn } from '@/lib/utils'
import { AttentionStat, DASH, DrillButton, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReportContext } from './report-context'
import { TargetProgress } from './targets'
import { useReport } from './use-report'

/** Owners and admins: every teammate side by side, and each team's totals. */
export function TeamReport({ period }: { period: Period }) {
  const { data, error, loading } = useReport('report_team', period, parseTeamReport)
  if (error) return <ReportError />
  if (loading || !data) return <ReportSkeleton />
  return <TeamReportBody report={data} period={period} />
}

function TeamReportBody({ report, period }: { report: Report; period: Period }) {
  const t = useTranslations('Reports.team')
  const formatDuration = useFormatDuration()
  const { drill } = useReportContext()
  const [sort, setSort] = useState<MemberSort>('wonValue')
  const money = (v: number) => formatCurrency(v, report.currency)
  const members = sortMembers(report.members, sort)
  const teams = teamTotals(report)
  const overdue = report.members.reduce((a, m) => a + m.followUpsOverdue, 0) + (report.unassigned?.followUpsOverdue ?? 0)
  const untouched = report.members.reduce((a, m) => a + m.untouched, 0) + (report.unassigned?.untouched ?? 0)
  const target = report.replyTargetMinutes
  const reply = (m: number | null) => (m == null ? DASH : formatDuration(m))

  const header = (key: MemberSort, label: string) => (
    <TableHead className="text-right" aria-sort={sort === key ? (key === 'medianMinutes' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => setSort(key)}
        className={cn(
          'inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          sort === key && 'text-foreground',
        )}
      >
        {label}
        {sort === key ? (
          key === 'medianMinutes' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />
        ) : null}
      </button>
    </TableHead>
  )

  const csv = () =>
    toCsv(
      [
        t('col.name'), t('col.role'), t('col.openChats'), t('col.newChats'), t('col.replies'), t('col.replyTimeMinutes'),
        t('col.overTarget'), t('col.untouched'), t('col.followUpsDue'), t('col.followUpsOverdue'), t('col.followUpsSet'),
        t('col.outcomes'), t('col.converted'), t('col.dealsWon'), `${t('col.wonValue')} (${report.currency})`, t('col.dealsLost'),
        `${t('col.openValue')} (${report.currency})`, t('col.conversion'), t('col.calls'), t('col.callMinutes'),
      ],
      members.map((m) => [
        m.name ?? '', m.role ?? '', m.openChats, m.newChats, m.replies, m.medianMinutes ?? '', m.overTarget, m.untouched,
        m.followUpsDue, m.followUpsOverdue, m.followUpsSet, m.outcomes, m.converted, m.dealsWon, m.wonValue, m.dealsLost,
        m.openValue, memberConversion(m) ?? '', m.calls, m.callMinutes,
      ]),
    )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AttentionStat label={t('attention.unassignedChats')} value={report.unassigned?.openChats ?? 0} href="/inbox" tone="warn" />
        <AttentionStat
          label={t('attention.untouched')}
          value={untouched}
          onClick={untouched ? () => drill({ kind: 'untouched', title: t('attention.untouched') }) : undefined}
          tone="warn"
        />
        <AttentionStat
          label={t('attention.overdue')}
          value={overdue}
          onClick={overdue ? () => drill({ kind: 'overdue', title: t('attention.overdue') }) : undefined}
          tone="warn"
        />
        <AttentionStat label={t('attention.aiReplies')} value={report.ai?.replies ?? 0} />
      </div>

      <ReportCard
        title={t('leaderboard.title')}
        description={t('leaderboard.description', { minutes: target })}
        csv={{ filename: `team-${period.from}-to-${period.to}.csv`, build: csv }}
      >
        {members.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('leaderboard.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('col.name')}</TableHead>
                  {header('newChats', t('col.newChats'))}
                  {header('replies', t('col.replies'))}
                  {header('medianMinutes', t('col.replyTime'))}
                  {header('untouched', t('col.untouched'))}
                  {header('followUpsOverdue', t('col.followUpsOverdue'))}
                  <TableHead className="text-right">{t('col.outcomes')}</TableHead>
                  {header('dealsWon', t('col.dealsWon'))}
                  {header('wonValue', t('col.wonValue'))}
                  {header('conversion', t('col.conversion'))}
                  {header('calls', t('col.calls'))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <MemberLine key={m.userId} m={m} target={target} money={money} reply={reply} />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">{t('leaderboard.notes')}</p>
      </ReportCard>

      {teams.length > 0 ? (
        <ReportCard
          title={t('teams.title')}
          description={t('teams.description')}
          csv={{
            filename: `teams-${period.from}-to-${period.to}.csv`,
            build: () =>
              toCsv(
                [t('teams.team'), t('teams.members'), t('col.newChats'), t('col.replies'), t('col.replyTimeMinutes'), t('col.untouched'), t('col.followUpsOverdue'), t('col.dealsWon'), `${t('col.wonValue')} (${report.currency})`, t('col.calls')],
                teams.map((x) => [x.name, x.members, x.newChats, x.replies, x.medianMinutes ?? '', x.untouched, x.followUpsOverdue, x.dealsWon, x.wonValue, x.calls]),
              ),
          }}
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('teams.team')}</TableHead>
                  <TableHead className="text-right">{t('teams.members')}</TableHead>
                  <TableHead className="text-right">{t('col.newChats')}</TableHead>
                  <TableHead className="text-right">{t('col.replies')}</TableHead>
                  <TableHead className="text-right">{t('col.replyTime')}</TableHead>
                  <TableHead className="text-right">{t('col.untouched')}</TableHead>
                  <TableHead className="text-right">{t('col.followUpsOverdue')}</TableHead>
                  <TableHead className="text-right">{t('col.dealsWon')}</TableHead>
                  <TableHead className="text-right">{t('col.wonValue')}</TableHead>
                  <TableHead className="text-right">{t('col.calls')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teams.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell className="font-medium">{x.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{x.members}</TableCell>
                    <TableCell className="text-right tabular-nums">{x.newChats.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{x.replies.toLocaleString()}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', x.medianMinutes != null && x.medianMinutes > target && 'text-status-serious')}>
                      {reply(x.medianMinutes)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{x.untouched.toLocaleString()}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', x.followUpsOverdue > 0 && 'text-status-serious')}>
                      {x.followUpsOverdue.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{x.dealsWon.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(x.wonValue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{x.calls.toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </ReportCard>
      ) : (
        <p className="text-xs text-muted-foreground">{t('teams.none')}</p>
      )}
    </div>
  )
}

function MemberLine({
  m,
  target,
  money,
  reply,
}: {
  m: MemberRow
  target: number
  money: (v: number) => string
  reply: (v: number | null) => string
}) {
  const t = useTranslations('Reports.team')
  const { drill, targets } = useReportContext()
  const conversion = memberConversion(m)
  const who = m.name || t('unnamed')
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium text-foreground">{m.name || t('unnamed')}</div>
        <div className="text-xs text-muted-foreground">
          {m.role ? t(`roles.${m.role}`) : null}
          {m.openChats ? ` · ${t('openChats', { count: m.openChats })}` : ''}
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">{m.newChats.toLocaleString()}</TableCell>
      <TableCell className="text-right tabular-nums">{m.replies.toLocaleString()}</TableCell>
      <TableCell className={cn('text-right tabular-nums', m.medianMinutes != null && m.medianMinutes > target && 'text-status-serious')}>
        {reply(m.medianMinutes)}
        {m.overTarget > 0 ? <div className="text-xs text-muted-foreground">{t('overTarget', { count: m.overTarget })}</div> : null}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', m.untouched > 0 && 'text-status-serious')}>
        {m.untouched > 0 ? (
          <DrillButton onClick={() => drill({ kind: 'untouched', user: m.userId, title: t('drillUntouched', { name: who }) })}>
            {m.untouched.toLocaleString()}
          </DrillButton>
        ) : (
          0
        )}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', m.followUpsOverdue > 0 && 'text-status-serious')}>
        {m.followUpsOverdue > 0 ? (
          <DrillButton onClick={() => drill({ kind: 'overdue', user: m.userId, title: t('drillOverdue', { name: who }) })}>
            {m.followUpsOverdue.toLocaleString()}
          </DrillButton>
        ) : (
          0
        )}
        {m.followUpsDue > 0 ? <div className="text-xs text-muted-foreground">{t('dueInPeriod', { count: m.followUpsDue })}</div> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {m.outcomes.toLocaleString()}
        {m.converted > 0 ? <div className="text-xs text-status-good">{t('convertedCount', { count: m.converted })}</div> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {m.dealsWon > 0 ? (
          <DrillButton onClick={() => drill({ kind: 'deals_won', user: m.userId, title: t('drillWon', { name: who }) })}>
            {m.dealsWon.toLocaleString()}
          </DrillButton>
        ) : (
          0
        )}
        {m.dealsLost > 0 ? <div className="text-xs text-muted-foreground">{t('lostCount', { count: m.dealsLost })}</div> : null}
        <TargetProgress actual={m.dealsWon} monthly={findTarget(targets, 'deals_won', m.userId)} compact />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {money(m.wonValue)}
        {m.openValue > 0 ? <div className="text-xs text-muted-foreground">{t('openValue', { amount: money(m.openValue) })}</div> : null}
        <TargetProgress actual={m.wonValue} monthly={findTarget(targets, 'revenue', m.userId)} format={money} compact />
      </TableCell>
      <TableCell className="text-right tabular-nums">{conversion == null ? DASH : `${conversion}%`}</TableCell>
      <TableCell className="text-right tabular-nums">
        {m.calls.toLocaleString()}
        {m.callMinutes > 0 ? <div className="text-xs text-muted-foreground">{t('callMinutes', { minutes: Math.round(m.callMinutes) })}</div> : null}
      </TableCell>
    </TableRow>
  )
}
