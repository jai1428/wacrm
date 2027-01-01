'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { formatCurrency } from '@/lib/currency'
import type { Period } from '@/lib/reports/period'
import { daysLeft, lowBalance, parseHealth, percent, type HealthReport as Report } from '@/lib/reports/report'
import { cn } from '@/lib/utils'
import { DASH, ReportCard, ReportError, ReportSkeleton } from './report-parts'
import { useReport } from './use-report'

/** Owners and admins: wallets and everything that can silently go wrong. */
export function HealthReport({ period }: { period: Period }) {
  const { data, error, loading } = useReport('report_health', period, parseHealth)
  if (error) return <ReportError />
  if (loading || !data) return <ReportSkeleton />
  return <HealthBody h={data} />
}

function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: 'bad' | 'good'; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">
        <span className={cn('font-medium', tone === 'bad' ? 'text-status-serious' : tone === 'good' ? 'text-status-good' : 'text-foreground')}>
          {value}
        </span>
        {hint ? <span className="ml-1.5 text-xs text-muted-foreground">{hint}</span> : null}
      </dd>
    </div>
  )
}

function Flag({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CheckCircle2 : AlertTriangle
  return (
    <p className={cn('mb-3 flex items-start gap-2 rounded-md px-3 py-2 text-sm', ok ? 'bg-status-good/10 text-status-good' : 'bg-status-serious/10 text-status-serious')}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

function HealthBody({ h }: { h: Report }) {
  const t = useTranslations('Reports.health')
  const format = useFormatter()
  const inr = (v: number) => formatCurrency(v, 'INR')
  const credits = (v: number) => t('credits', { credits: format.number(v, { maximumFractionDigits: 2 }) })
  const date = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' }) : t('never'))

  const mw = h.wallets.message
  const aw = h.wallets.ai
  const aiTotal = Math.round((aw.topupCredits + aw.planCredits) * 100) / 100
  const mDays = daysLeft(mw.balance, mw.used30d)
  const aDays = daysLeft(aiTotal, aw.used30d)
  const mLow = lowBalance(mw.balance, mw.used30d)
  const aLow = lowBalance(aiTotal, aw.used30d)

  const b = h.broadcasts
  const raw = (h.number?.quality ?? '').toUpperCase()
  const quality = !raw ? '' : raw === 'GREEN' || raw === 'HIGH' ? 'GREEN' : raw === 'YELLOW' || raw === 'MEDIUM' ? 'YELLOW' : raw === 'RED' || raw === 'LOW' ? 'RED' : 'UNKNOWN'
  const qualityOk = !quality || quality === 'GREEN' || quality === 'UNKNOWN'
  const connected = h.number?.status === 'connected'
  const hookIssues = h.incomingHooks.errors + h.incomingHooks.partial
  const formIssues = h.leadForms.errors + h.leadForms.noPhone + h.leadForms.partial
  const webhookIssues = h.outgoingWebhooks.reduce((a, x) => a + x.failures, 0)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard
          title={t('wallet.message')}
          description={t('wallet.messageDescription')}
          action={
            <Link href="/wallet" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('wallet.topUp')}
            </Link>
          }
        >
          <p className={cn('text-3xl font-semibold tracking-tight tabular-nums', mLow ? 'text-status-serious' : 'text-foreground')}>{inr(mw.balance)}</p>
          <p className="mb-3 text-xs text-muted-foreground">{t('wallet.left')}</p>
          <dl className="divide-y divide-border">
            <Stat label={t('wallet.usedPeriod')} value={inr(mw.usedPeriod)} />
            <Stat label={t('wallet.perDay')} value={mw.used30d ? inr(mw.used30d / 30) : DASH} />
            <Stat
              label={t('wallet.lasts')}
              value={mDays == null ? t('wallet.noRecentUse') : t('wallet.days', { days: mDays })}
              tone={mLow ? 'bad' : undefined}
            />
            <Stat label={t('wallet.lastTopup')} value={date(mw.lastTopupAt)} />
          </dl>
        </ReportCard>

        <ReportCard
          title={t('wallet.ai')}
          description={t('wallet.aiDescription')}
          action={
            <Link href="/wallet" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('wallet.topUp')}
            </Link>
          }
        >
          <p className={cn('text-3xl font-semibold tracking-tight tabular-nums', aLow ? 'text-status-serious' : 'text-foreground')}>{credits(aiTotal)}</p>
          <p className="mb-3 text-xs text-muted-foreground">
            {t('wallet.aiLeft', {
              topup: format.number(aw.topupCredits, { maximumFractionDigits: 2 }),
              plan: format.number(aw.planCredits, { maximumFractionDigits: 2 }),
              allowance: format.number(aw.planAllowance, { maximumFractionDigits: 2 }),
            })}
            {h.creditPriceInr != null ? ` · ${t('wallet.worth', { amount: inr(aiTotal * h.creditPriceInr) })}` : ''}
          </p>
          <dl className="divide-y divide-border">
            <Stat label={t('wallet.usedPeriod')} value={credits(aw.usedPeriod)} />
            <Stat label={t('wallet.perDay')} value={aw.used30d ? credits(Math.round((aw.used30d / 30) * 100) / 100) : DASH} />
            <Stat
              label={t('wallet.lasts')}
              value={aDays == null ? t('wallet.noRecentUse') : t('wallet.days', { days: aDays })}
              tone={aLow ? 'bad' : undefined}
            />
            <Stat label={t('wallet.lastTopup')} value={date(aw.lastTopupAt)} />
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            <Link href="/agents?tab=usage" className="font-medium text-primary hover:underline">
              {t('wallet.aiUsage')}
            </Link>
          </p>
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard title={t('number.title')} description={t('number.description')}>
          {!h.number ? (
            <Flag ok={false}>{t('number.notConnected')}</Flag>
          ) : (
            <>
              <Flag ok={connected && qualityOk && !h.number.registrationError}>
                {!connected
                  ? t('number.disconnected')
                  : h.number.registrationError
                    ? t('number.registrationError')
                    : qualityOk
                      ? t('number.ok')
                      : t('number.lowQuality', { quality: t(`number.q.${quality}`) })}
              </Flag>
              <dl className="divide-y divide-border">
                <Stat label={t('number.quality')} value={quality ? t(`number.q.${quality}`) : t('number.unknown')} tone={quality ? (qualityOk ? 'good' : 'bad') : undefined} hint={h.number.qualityAt ? date(h.number.qualityAt) : undefined} />
                <Stat label={t('number.connected')} value={date(h.number.connectedAt)} />
              </dl>
              {h.number.registrationError ? <p className="mt-2 text-xs text-muted-foreground">{h.number.registrationError}</p> : null}
            </>
          )}
        </ReportCard>

        <ReportCard
          title={t('broadcasts.title')}
          description={t('broadcasts.description')}
          action={
            <Link href="/broadcasts" className="px-2 text-sm font-medium text-primary hover:underline">
              {t('broadcasts.open')}
            </Link>
          }
        >
          {b.count === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('broadcasts.none')}</p>
          ) : (
            <>
              <dl className="divide-y divide-border">
                <Stat label={t('broadcasts.sentCount')} value={b.count.toLocaleString()} hint={t('broadcasts.recipients', { count: b.recipients })} />
                <Stat label={t('broadcasts.delivered')} value={pct(percent(b.delivered, b.sent))} hint={b.delivered.toLocaleString()} />
                <Stat label={t('broadcasts.read')} value={pct(percent(b.read, b.delivered))} hint={b.read.toLocaleString()} />
                <Stat label={t('broadcasts.replied')} value={pct(percent(b.replied, b.delivered))} hint={b.replied.toLocaleString()} />
                <Stat label={t('broadcasts.failed')} value={b.failed.toLocaleString()} tone={b.failed > 0 ? 'bad' : undefined} hint={pct(percent(b.failed, b.recipients))} />
                {b.paused > 0 ? <Stat label={t('broadcasts.paused')} value={b.paused.toLocaleString()} tone="bad" /> : null}
              </dl>
              <TopList title={t('topReasons')} items={b.topErrors.map((e) => ({ label: e.error, count: e.count }))} />
            </>
          )}
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard title={t('messages.title')} description={t('messages.description')}>
          <dl className="divide-y divide-border">
            <Stat label={t('messages.outgoing')} value={h.messages.outgoing.toLocaleString()} />
            <Stat
              label={t('messages.failed')}
              value={h.messages.failed.toLocaleString()}
              tone={h.messages.failed > 0 ? 'bad' : 'good'}
              hint={pct(percent(h.messages.failed, h.messages.outgoing))}
            />
          </dl>
          <TopList
            title={t('messages.top')}
            items={h.messages.topErrors.map((e) => ({ label: `${e.code ?? '—'} · ${e.title || t('messages.unknown')}`, count: e.count }))}
          />
        </ReportCard>

        <ReportCard
          title={t('automations.title')}
          description={t('automations.description')}
          action={
            <Link href="/automations" className="px-2 text-sm font-medium text-primary hover:underline">
              {t('automations.open')}
            </Link>
          }
        >
          <dl className="divide-y divide-border">
            <Stat label={t('automations.runs')} value={h.automations.runs.toLocaleString()} />
            <Stat
              label={t('automations.failed')}
              value={(h.automations.failed + h.automations.partial).toLocaleString()}
              tone={h.automations.failed + h.automations.partial > 0 ? 'bad' : undefined}
              hint={h.automations.partial ? t('automations.partial', { count: h.automations.partial }) : undefined}
            />
            <Stat label={t('automations.flowRuns')} value={h.flows.runs.toLocaleString()} hint={t('automations.flowDone', { count: h.flows.completed })} />
            <Stat
              label={t('automations.flowProblems')}
              value={(h.flows.failed + h.flows.timedOut).toLocaleString()}
              tone={h.flows.failed > 0 ? 'bad' : undefined}
              hint={t('automations.flowSplit', { failed: h.flows.failed, timedOut: h.flows.timedOut, handedOff: h.flows.handedOff })}
            />
          </dl>
          {h.automations.top.length ? (
            <div className="mt-3">
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t('automations.top')}</p>
              <ul className="space-y-1.5">
                {h.automations.top.map((a) => (
                  <li key={a.id} className="text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-foreground">{a.name}</span>
                      <span className="shrink-0 tabular-nums text-status-serious">{a.failed}</span>
                    </div>
                    {a.lastError ? <p className="truncate text-xs text-muted-foreground" title={a.lastError}>{a.lastError}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </ReportCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportCard
          title={t('integrations.title')}
          description={t('integrations.description')}
          action={
            <Link href="/connections" className="px-2 text-sm font-medium text-primary hover:underline">
              {t('integrations.open')}
            </Link>
          }
        >
          <dl className="divide-y divide-border">
            <Stat
              label={t('integrations.incoming')}
              value={h.incomingHooks.received.toLocaleString()}
              hint={hookIssues ? t('integrations.issues', { count: hookIssues }) : undefined}
              tone={hookIssues ? 'bad' : undefined}
            />
            <Stat
              label={t('integrations.leadForms')}
              value={h.leadForms.received.toLocaleString()}
              hint={formIssues ? t('integrations.formIssues', { errors: h.leadForms.errors, noPhone: h.leadForms.noPhone }) : undefined}
              tone={formIssues ? 'bad' : undefined}
            />
            {h.outgoingWebhooks.length === 0 ? (
              <Stat label={t('integrations.outgoing')} value={t('integrations.noneSet')} />
            ) : (
              h.outgoingWebhooks.map((x, i) => (
                <Stat
                  key={`${x.host}-${i}`}
                  label={t('integrations.outgoingTo', { host: x.host ?? '—' })}
                  value={x.active ? (x.failures ? t('integrations.failures', { count: x.failures }) : t('integrations.healthy')) : t('integrations.paused')}
                  tone={x.failures ? 'bad' : x.active ? 'good' : undefined}
                  hint={x.lastDeliveryAt ? t('integrations.last', { date: date(x.lastDeliveryAt) }) : undefined}
                />
              ))
            )}
          </dl>
          {webhookIssues + hookIssues + formIssues === 0 ? <p className="mt-2 text-xs text-status-good">{t('integrations.allGood')}</p> : null}
        </ReportCard>

        <ReportCard
          title={t('ai.title')}
          description={t('ai.description')}
          action={
            <Link href="/agents?tab=usage" className="px-2 text-sm font-medium text-primary hover:underline">
              {t('ai.open')}
            </Link>
          }
        >
          <dl className="divide-y divide-border">
            <Stat label={t('ai.calls')} value={h.ai.calls.toLocaleString()} />
            <Stat label={t('ai.failed')} value={h.ai.failed.toLocaleString()} tone={h.ai.failed ? 'bad' : undefined} hint={pct(percent(h.ai.failed, h.ai.calls))} />
            <Stat label={t('ai.blocked')} value={h.ai.blocked.toLocaleString()} tone={h.ai.blocked ? 'bad' : undefined} />
          </dl>
          {h.ai.blocked ? <p className="mt-2 text-xs text-muted-foreground">{t('ai.blockedNote')}</p> : null}
        </ReportCard>
      </div>
    </div>
  )
}

function pct(v: number | null): string {
  return v == null ? DASH : `${v}%`
}

function TopList({ title, items }: { title: string; items: { label: string; count: number }[] }) {
  if (items.length === 0) return null
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="space-y-1">
        {items.map((x, i) => (
          <li key={`${x.label}-${i}`} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-foreground" title={x.label}>
              {x.label}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{x.count.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
