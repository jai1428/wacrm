'use client'

import { useCallback, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Activity, Briefcase, TrendingUp, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { periodFromParams, periodParams, todayIn, type Period } from '@/lib/reports/period'
import { BusinessReport } from './business-report'
import { HealthReport } from './health-report'
import { MyReport } from './my-report'
import { PeriodPicker } from './period-picker'
import { ReportSkeleton } from './report-parts'
import { ReportProvider } from './report-context'
import { TargetsButton } from './targets'
import { TeamReport } from './team-report'

type Tab = 'business' | 'team' | 'health'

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
  const tab: Tab = wanted === 'team' || wanted === 'health' ? wanted : 'business'

  const update = useCallback(
    (next: { period?: Period; tab?: Tab }) => {
      const params = new URLSearchParams()
      const p = next.period ?? period
      for (const [k, v] of Object.entries(periodParams(p))) params.set(k, v)
      const nt = next.tab ?? tab
      if (nt !== 'business') params.set('tab', nt)
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    },
    [period, tab, pathname, router],
  )

  return (
    <ReportProvider period={period}>
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-primary" aria-hidden />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{manager ? t('descriptionManager') : t('descriptionMine')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker key={`${period.preset}:${period.from}:${period.to}`} period={period} today={today} onChange={(p) => update({ period: p })} />
          {manager ? <TargetsButton currency={defaultCurrency || 'INR'} /> : null}
        </div>
      </div>

      <div className="mt-6">
        {profileLoading || !accountRole ? (
          <ReportSkeleton />
        ) : manager ? (
          <Tabs value={tab} onValueChange={(v) => update({ tab: v as Tab })}>
            <TabsList>
              <TabsTrigger value="business">
                <Briefcase className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.business')}
              </TabsTrigger>
              <TabsTrigger value="team">
                <Users className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.team')}
              </TabsTrigger>
              <TabsTrigger value="health">
                <Activity className="mr-1.5 h-4 w-4" aria-hidden /> {t('tabs.health')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="business" className="mt-4">
              {tab === 'business' ? <BusinessReport period={period} /> : null}
            </TabsContent>
            <TabsContent value="team" className="mt-4">
              {tab === 'team' ? <TeamReport period={period} /> : null}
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
    </ReportProvider>
  )
}
