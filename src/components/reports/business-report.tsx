'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'

import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { KpiTile } from '@/components/dashboard/kpi-tile'
import { useLeadSourceLabel } from '@/components/leads/lead-panel'
import { compare } from '@/lib/dashboard/overview'
import { formatCurrency } from '@/lib/currency'
import { periodDays, type Period } from '@/lib/reports/period'
import {
  costPer,
  funnel,
  parseBusinessReport,
  percent,
  returnMultiple,
  sameMoney,
  toCsv,
  totalSpend,
  findTarget,
  type BusinessReport as Report,
  type FunnelStep,
} from '@/lib/reports/report'
import { DASH, DrillButton, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReportContext } from './report-context'
import { TargetProgress } from './targets'
import { TrendCard } from './trend-card'
import { useReport } from './use-report'

const NO_CHANGE = { percent: null, trend: 'flat', tone: 'neutral' } as const

const FUNNEL_DRILL: Record<FunnelStep, 'leads' | 'replied' | 'in_pipeline' | 'won_leads'> = {
  leads: 'leads',
  replied: 'replied',
  inPipeline: 'in_pipeline',
  wonLeads: 'won_leads',
}

function pctText(v: number | null) {
  return v == null ? DASH : `${v}%`
}

/** Owners and admins: where leads come from, what they turn into, and what it cost. */
export function BusinessReport({ period }: { period: Period }) {
  const { data, error, loading } = useReport('report_business', period, parseBusinessReport)
  if (error) return <ReportError />
  if (loading || !data) return <ReportSkeleton />
  return <BusinessReportBody report={data} period={period} />
}

function BusinessReportBody({ report, period }: { report: Report; period: Period }) {
  const t = useTranslations('Reports.business')
  const tr = useTranslations('Reports')
  const sourceLabel = useLeadSourceLabel()
  const { drill, targets } = useReportContext()
  const { current: c, previous: p, currency } = report
  const money = (v: number) => formatCurrency(v, currency)
  const adMoney = (v: number) => formatCurrency(v, report.adCurrency ?? currency)
  const walletMoney = (v: number) => formatCurrency(v, report.walletCurrency)
  const vs = tr('vsPrevious', { days: periodDays(period.from, period.to) })
  const file = (name: string) => `${name}-${period.from}-to-${period.to}.csv`

  const replyRate = percent(c.replied, c.leads)
  const replyRatePrev = percent(p.replied, p.leads)
  const cpl = costPer(c.adSpend, c.adLeads)
  const cplPrev = costPer(p.adSpend, p.adLeads)
  const spend = totalSpend(c)
  const canAdd = sameMoney(report)
  const multiple = canAdd ? returnMultiple(c.revenue, spend) : null
  const steps = funnel(c)
  // AI credits have no rupee price until the platform sets one: show credits, not ₹0.
  const aiUnpriced = c.aiCredits > 0 && c.aiSpend === 0

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiTile
          title={t('kpi.leads')}
          info={t('kpi.leadsInfo')}
          value={c.leads.toLocaleString()}
          change={compare(c.leads, p.leads)}
          comparisonLabel={vs}
          footer={
            <>
              <p className="text-xs text-muted-foreground">{t('kpi.adLeads', { count: c.adLeads })}</p>
              <TargetProgress actual={c.leads} monthly={findTarget(targets, 'leads')} />
            </>
          }
        />
        <KpiTile
          title={t('kpi.replyRate')}
          info={t('kpi.replyRateInfo')}
          value={pctText(replyRate)}
          change={compare(replyRate, replyRatePrev)}
          comparisonLabel={vs}
          footer={<p className="text-xs text-muted-foreground">{t('kpi.replied', { count: c.replied })}</p>}
        />
        <KpiTile
          title={t('kpi.dealsWon')}
          info={t('kpi.dealsWonInfo')}
          value={c.dealsWon.toLocaleString()}
          change={compare(c.dealsWon, p.dealsWon)}
          comparisonLabel={vs}
          footer={
            <>
              <p className="text-xs text-muted-foreground">
                {c.dealsWon ? (
                  <DrillButton onClick={() => drill({ kind: 'deals_won', title: t('kpi.dealsWon') })}>{t('kpi.seeDeals')}</DrillButton>
                ) : (
                  t('kpi.wonLeads', { count: c.wonLeads })
                )}
              </p>
              <TargetProgress actual={c.dealsWon} monthly={findTarget(targets, 'deals_won')} />
            </>
          }
        />
        <KpiTile
          title={t('kpi.revenue')}
          info={t('kpi.revenueInfo')}
          value={money(c.revenue)}
          change={compare(c.revenue, p.revenue)}
          comparisonLabel={vs}
          footer={
            <>
              <p className="text-xs text-muted-foreground">
                {c.dealsWon ? t('kpi.average', { amount: money(c.revenue / c.dealsWon) }) : t('kpi.noSales')}
              </p>
              <TargetProgress actual={c.revenue} monthly={findTarget(targets, 'revenue')} format={money} />
            </>
          }
        />
        <KpiTile
          title={t('kpi.costPerLead')}
          info={t('kpi.costPerLeadInfo')}
          value={cpl == null ? DASH : adMoney(cpl)}
          change={compare(cpl, cplPrev, true)}
          comparisonLabel={vs}
          footer={<p className="text-xs text-muted-foreground">{t('kpi.adSpend', { amount: adMoney(c.adSpend) })}</p>}
        />
        <KpiTile
          title={t('kpi.openPipeline')}
          info={t('kpi.openPipelineInfo')}
          value={money(report.openPipeline.value)}
          change={NO_CHANGE}
          comparisonLabel={t('kpi.rightNow')}
          footer={<p className="text-xs text-muted-foreground">{t('kpi.openDeals', { count: report.openPipeline.deals })}</p>}
        />
      </div>

      {report.otherCurrencyDeals > 0 ? (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {t('otherCurrency', { count: report.otherCurrencyDeals, currency })}
        </p>
      ) : null}

      <TrendCard period={period} adCurrency={report.adCurrency} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard title={t('funnel.title')} description={t('funnel.description')}>
          {c.leads === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('funnel.empty')}</p>
          ) : (
            <ol className="space-y-3">
              {steps.map((s) => (
                <li key={s.step}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-foreground">{t(`funnel.${s.step}`)}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {s.count > 0 ? (
                        <DrillButton
                          onClick={() => drill({ kind: FUNNEL_DRILL[s.step], title: t(`funnel.${s.step}`) })}
                          className="font-medium text-foreground"
                        >
                          {s.count.toLocaleString()}
                        </DrillButton>
                      ) : (
                        <span className="font-medium text-foreground">0</span>
                      )}
                      {s.ofLeads != null ? ` (${s.ofLeads}%)` : ''}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max((s.count / c.leads) * 100, s.count ? 2 : 0)}%` }}
                    />
                  </div>
                  {s.ofPrevious != null ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('funnel.ofPrevious', { percent: s.ofPrevious })}
                      {s.step === 'replied' && c.leads > c.replied ? (
                        <>
                          {' · '}
                          <DrillButton
                            onClick={() => drill({ kind: 'not_replied', title: t('funnel.notReplied') })}
                            className="font-medium text-primary"
                          >
                            {t('funnel.seeNotReplied', { count: c.leads - c.replied })}
                          </DrillButton>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </ReportCard>

        <ReportCard title={t('spend.title')} description={t('spend.description')}>
          <dl className="divide-y divide-border text-sm">
            <SpendRow label={t('spend.ads')} value={adMoney(c.adSpend)} previous={p.adSpend ? adMoney(p.adSpend) : null} />
            <SpendRow label={t('spend.messageFees')} value={walletMoney(c.messageFees)} previous={p.messageFees ? walletMoney(p.messageFees) : null} />
            <SpendRow
              label={t('spend.ai')}
              value={aiUnpriced ? t('spend.aiCredits', { credits: c.aiCredits }) : walletMoney(c.aiSpend)}
              hint={aiUnpriced || !c.aiCredits ? undefined : t('spend.aiCredits', { credits: c.aiCredits })}
              previous={p.aiSpend ? walletMoney(p.aiSpend) : null}
            />
            {canAdd ? <SpendRow label={t('spend.total')} value={money(spend)} strong /> : null}
            <SpendRow label={t('spend.revenue')} value={money(c.revenue)} strong />
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">
            {!canAdd
              ? t('spend.mixedCurrency')
              : multiple == null
                ? t('spend.noSpend')
                : t('spend.multiple', { multiple })}
          </p>
          {aiUnpriced ? <p className="mt-2 text-xs text-muted-foreground">{t('spend.aiUnpriced')}</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            <Link href="/ads" className="font-medium text-primary hover:underline">
              {t('spend.adsLink')}
            </Link>
            {' · '}
            <Link href="/wallet" className="font-medium text-primary hover:underline">
              {t('spend.walletLink')}
            </Link>
          </p>
        </ReportCard>
      </div>

      <ReportCard
        title={t('sources.title')}
        description={t('sources.description')}
        csv={
          report.bySource.length
            ? {
                filename: file('lead-sources'),
                build: () =>
                  toCsv(
                    [t('sources.source'), t('sources.leads'), t('sources.replied'), t('sources.wonLeads'), t('sources.conversion'), t('sources.dealsWon'), `${t('sources.revenue')} (${currency})`],
                    report.bySource.map((s) => [
                      sourceLabel(s.source === 'unknown' ? null : s.source),
                      s.leads,
                      s.replied,
                      s.wonLeads,
                      percent(s.wonLeads, s.leads) ?? '',
                      s.dealsWon,
                      s.revenue,
                    ]),
                  ),
              }
            : null
        }
      >
        {report.bySource.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('sources.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('sources.source')}</TableHead>
                  <TableHead className="text-right">{t('sources.leads')}</TableHead>
                  <TableHead className="text-right">{t('sources.replyRate')}</TableHead>
                  <TableHead className="text-right">{t('sources.wonLeads')}</TableHead>
                  <TableHead className="text-right">{t('sources.conversion')}</TableHead>
                  <TableHead className="text-right">{t('sources.dealsWon')}</TableHead>
                  <TableHead className="text-right">{t('sources.revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.bySource.map((s) => (
                  <TableRow key={s.source}>
                    <TableCell className="font-medium">
                      {s.leads > 0 ? (
                        <DrillButton
                          onClick={() =>
                            drill({ kind: 'source', key: s.source, title: sourceLabel(s.source === 'unknown' ? null : s.source) })
                          }
                        >
                          {sourceLabel(s.source === 'unknown' ? null : s.source)}
                        </DrillButton>
                      ) : (
                        sourceLabel(s.source === 'unknown' ? null : s.source)
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.leads.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{pctText(percent(s.replied, s.leads))}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.wonLeads.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{pctText(percent(s.wonLeads, s.leads))}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.dealsWon.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </ReportCard>

      <ReportCard
        title={t('campaigns.title')}
        description={t('campaigns.description')}
        csv={
          report.byCampaign.length
            ? {
                filename: file('ad-campaigns'),
                build: () =>
                  toCsv(
                    [t('campaigns.campaign'), t('campaigns.spend'), t('campaigns.clicks'), t('campaigns.leads'), t('campaigns.costPerLead'), t('campaigns.dealsWon'), t('campaigns.costPerSale'), `${t('campaigns.revenue')} (${currency})`, t('campaigns.return')],
                    report.byCampaign.map((x) => [
                      x.name,
                      x.spend,
                      x.clicks,
                      x.leads,
                      costPer(x.spend, x.leads)?.toFixed(2) ?? '',
                      x.dealsWon,
                      costPer(x.spend, x.dealsWon)?.toFixed(2) ?? '',
                      x.revenue,
                      canAdd ? (returnMultiple(x.revenue, x.spend) ?? '') : '',
                    ]),
                  ),
              }
            : null
        }
      >
        {report.byCampaign.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t('campaigns.empty')}{' '}
            <Link href="/ads" className="font-medium text-primary hover:underline">
              {t('campaigns.connect')}
            </Link>
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('campaigns.campaign')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.spend')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.leads')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.costPerLead')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.dealsWon')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.costPerSale')}</TableHead>
                  <TableHead className="text-right">{t('campaigns.revenue')}</TableHead>
                  {canAdd ? <TableHead className="text-right">{t('campaigns.return')}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.byCampaign.map((x) => {
                  const perLead = costPer(x.spend, x.leads)
                  const perSale = costPer(x.spend, x.dealsWon)
                  const ret = returnMultiple(x.revenue, x.spend)
                  return (
                    <TableRow key={x.key}>
                      <TableCell className="max-w-64 truncate font-medium" title={x.name}>
                        {x.leads > 0 ? (
                          <DrillButton onClick={() => drill({ kind: 'campaign', key: x.key, title: x.name })}>{x.name}</DrillButton>
                        ) : (
                          x.name
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{adMoney(x.spend)}</TableCell>
                      <TableCell className="text-right tabular-nums">{x.leads.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {perLead == null ? (x.spend > 0 ? t('campaigns.noLeads') : DASH) : adMoney(perLead)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{x.dealsWon.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{perSale == null ? DASH : adMoney(perSale)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(x.revenue)}</TableCell>
                      {canAdd ? (
                        <TableCell className="text-right tabular-nums">{ret == null ? DASH : `${ret}×`}</TableCell>
                      ) : null}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </ReportCard>

      <ReportCard
        title={t('pipeline.title')}
        description={t('pipeline.description')}
        action={
          <Link href="/pipelines" className="px-2 text-sm font-medium text-primary hover:underline">
            {t('pipeline.open')}
          </Link>
        }
      >
        {report.pipeline.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('pipeline.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('pipeline.pipeline')}</TableHead>
                  <TableHead>{t('pipeline.stage')}</TableHead>
                  <TableHead className="text-right">{t('pipeline.deals')}</TableHead>
                  <TableHead className="text-right">{t('pipeline.value')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.pipeline.map((s, i) => (
                  <TableRow key={`${s.pipeline}-${s.stage}-${i}`}>
                    <TableCell className="text-muted-foreground">{s.pipeline}</TableCell>
                    <TableCell className="font-medium">{s.stage}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.deals.toLocaleString()}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2}>{t('pipeline.total')}</TableCell>
                  <TableCell className="text-right tabular-nums">{report.openPipeline.deals.toLocaleString()}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(report.openPipeline.value)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        )}
      </ReportCard>
    </div>
  )
}

function SpendRow({
  label,
  value,
  previous,
  hint,
  strong,
}: {
  label: string
  value: string
  previous?: string | null
  hint?: string
  strong?: boolean
}) {
  const t = useTranslations('Reports.business.spend')
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className={strong ? 'font-medium text-foreground' : 'text-muted-foreground'}>
        {label}
        {hint ? <span className="ml-1.5 text-xs text-muted-foreground">{hint}</span> : null}
      </dt>
      <dd className="text-right tabular-nums">
        <span className={strong ? 'font-semibold text-foreground' : 'text-foreground'}>{value}</span>
        {previous ? <span className="ml-2 text-xs text-muted-foreground">{t('previous', { amount: previous })}</span> : null}
      </dd>
    </div>
  )
}
