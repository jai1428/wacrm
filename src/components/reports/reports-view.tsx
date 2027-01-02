'use client'

import { useCallback, useEffect, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Activity, Briefcase, GitCompareArrows, Layers, Sparkles, TrendingUp, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { createClient } from '@/lib/supabase/client'
import { browserTimeZone } from '@/lib/dashboard/overview'
import { customPeriod, periodFromParams, periodParams, todayIn, type Period } from '@/lib/reports/period'
import { COHORT_MONTHS } from '@/lib/reports/saved'
import { AdvisorReport } from './advisor-report'
import { BusinessReport } from './business-report'
import { AGAINST, CompareReport, type Against } from './compare-report'
import { DigestsButton } from './digests'
import { ExportMenu, ReportExportProvider } from './report-export'
import { SavedReportsMenu } from './saved-reports'
import { StagesReport } from './stages-report'
import { HealthReport } from './health-report'
import { MyReport } from './my-report'
import { PeriodPicker, usePeriodLabel } from './period-picker'
import { ReportSkeleton } from './report-parts'
import { ReportProvider } from './report-context'
import { TargetsButton } from './targets'
import { TeamReport } from './team-report'

type Tab = 'business' | 'advisor' | 'team' | 'compare' | 'stages' | 'health'
const TABS: Tab[] = ['business', 'advisor', 'team', 'compare', 'stages', 'health']

/**
 * Reports (roadmap #73). Owners and admins see the business and the
 * team; everyone else sees their own numbers. The period and tab live
 * in the URL so a view can be bookmarked or shared with a teammate.
 */
export function ReportsView() {
  const t = useTranslations('Reports')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { accountRole, profileLoading, defaultCurrency } = useAuth()
  const manager = accountRole ? canEditSettings(accountRole) : false
  const today = todayIn()
  const period = useMemo(() => periodFromParams(new URLSearchParams(searchParams.toString()), today), [searchParams, today])
  const wanted = searchParams.get('tab')
  const tab: Tab = TABS.includes(wanted as Tab) ? (wanted as Tab) : 'business'
  const label = usePeriodLabel()

  // Compare and cohort choices live in the address too, so saved reports and links keep them.
  const vsRaw = searchParams.get('vs')
  const against: Against = AGAINST.includes(vsRaw as Against) ? (vsRaw as Against) : 'previous'
  const vsCustom = useMemo(
    () => (against === 'custom' ? customPeriod(searchParams.get('vsFrom'), searchParams.get('vsTo'), today) : null),
    [against, searchParams, today],
  )
  const monthsRaw = Number(searchParams.get('months'))
  const months = (COHORT_MONTHS as readonly number[]).includes(monthsRaw) ? monthsRaw : 6

  const update = useCallback(
    (next: { period?: Period; tab?: Tab; extra?: Record<string, string | null> }) => {
      const params = new URLSearchParams()
      const p = next.period ?? period
      for (const [k, v] of Object.entries(periodParams(p))) params.set(k, v)
      const nt = next.tab ?? tab
      if (nt !== 'business') params.set('tab', nt)
      for (const k of ['vs', 'vsFrom', 'vsTo', 'months']) {
        const v = next.extra && k in next.extra ? next.extra[k] : searchParams.get(k)
        if (v) params.set(k, v)
      }
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    },
    [period, tab, pathname, router, searchParams],
  )

  // The daily summary is counted in the workspace's time zone; the first
  // owner or admin to open Reports sets it from their browser.
  useEffect(() => {
    if (!manager) return
    void createClient().rpc('set_report_time_zone', { p_tz: browserTimeZone(), p_only_if_missing: true })
  }, [manager])

  const tabName = manager ? t(`tabs.${tab}`) : t('title')
  const periodText = label(period)

  return (
    <ReportProvider period={period}>
    <ReportExportProvider>
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-primary" aria-hidden />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground print:hidden">{manager ? t('descriptionManager') : t('descriptionMine')}</p>
          <p className="mt-1 hidden text-sm text-foreground print:block">
            {tabName} · {periodText}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <PeriodPicker key={`${period.preset}:${period.from}:${period.to}`} period={period} today={today} onChange={(p) => update({ period: p })} />
          <SavedReportsMenu manager={manager} suggestedName={`${tabName} · ${periodText}`} />
          <ExportMenu
            key={tab}
            filename={`${manager ? tab : 'my-numbers'}-${period.from}-to-${period.to}`}
            about={[
              [t('export.report'), `${t('title')}: ${tabName}`],
              [t('export.period'), `${periodText} (${period.from} – ${period.to})`],
              [t('export.downloaded'), new Date().toLocaleString()],
            ]}
          />
          {manager ? <DigestsButton /> : null}
          {manager ? <TargetsButton currency={defaultCurrency || 'INR'} /> : null}
        </div>
      </div>

      <div className="mt-6">
        {profileLoading || !accountRole ? (
          <ReportSkeleton />
        ) : manager ? (
          <Tabs value={tab} onValueChange={(v) => update({ tab: v as Tab })}>
            <TabsList className="print:hidden">
              <TabsTrigger value="business">
                <Briefcase className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.business')}
              </TabsTrigger>
              <TabsTrigger value="advisor">
                <Sparkles className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.advisor')}
              </TabsTrigger>
              <TabsTrigger value="team">
                <Users className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.team')}
              </TabsTrigger>
              <TabsTrigger value="compare">
                <GitCompareArrows className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.compare')}
              </TabsTrigger>
              <TabsTrigger value="stages">
                <Layers className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.stages')}
              </TabsTrigger>
              <TabsTrigger value="health">
                <Activity className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.health')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="business" className="mt-4">
              {tab === 'business' ? <BusinessReport period={period} /> : null}
            </TabsContent>
            <TabsContent value="advisor" className="mt-4">
              {tab === 'advisor' ? <AdvisorReport period={period} /> : null}
            </TabsContent>
            <TabsContent value="team" className="mt-4">
              {tab === 'team' ? <TeamReport period={period} /> : null}
            </TabsContent>
            <TabsContent value="compare" className="mt-4">
              {tab === 'compare' ? (
                <CompareReport
                  period={period}
                  today={today}
                  against={against}
                  custom={vsCustom}
                  onChange={(a, c) =>
                    update({ extra: { vs: a === 'previous' ? null : a, vsFrom: a === 'custom' && c ? c.from : null, vsTo: a === 'custom' && c ? c.to : null } })
                  }
                />
              ) : null}
            </TabsContent>
            <TabsContent value="stages" className="mt-4">
              {tab === 'stages' ? <StagesReport period={period} months={months} onMonths={(m) => update({ extra: { months: m === 6 ? null : String(m) } })} /> : null}
            </TabsContent>
            <TabsContent value="health" className="mt-4">
              {tab === 'health' ? <HealthReport period={period} /> : null}
            </TabsContent>
          </Tabs>
        ) : (
          <MyReport period={period} />
        )}
      </div>
    </div>
    </ReportExportProvider>
    </ReportProvider>
  )
}
