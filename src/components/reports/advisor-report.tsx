'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { AlertTriangle, CalendarClock, Eye, Loader2, MessageCircleQuestion, Send, Sparkles, ThumbsUp } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { MAX_QUESTION, parseAdvisorReport, type AdvisorReport as Report, type Severity, type Signal, type Tip } from '@/lib/advisor/advisor'
import type { Period } from '@/lib/reports/period'
import { cn } from '@/lib/utils'
import { ReportSkeleton } from './report-parts'
import { usePeriodLabel } from './period-picker'

type AiState = 'ready' | 'no_ai' | 'no_balance'
interface Settings {
  weekly: boolean
  weekday: number
  hour: number
  timeZone: string | null
  nextRunAt: string | null
}
interface Loaded {
  report: Report | null
  ai: AiState
  settings: Settings
}

const FIX_HREF: Record<NonNullable<Report['aiSkipped']>, string | null> = {
  no_ai: '/agents',
  no_balance: '/wallet',
  blocked: '/agents?tab=usage',
  failed: null,
}

/**
 * Reports → Advisor (roadmap #75): advice written from the workspace's
 * own numbers, questions about them, and the weekly schedule. Owners
 * and admins only (the API checks too).
 */
export function AdvisorReport({ period }: { period: Period }) {
  const t = useTranslations('Advisor')
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState(false)
  const [writing, setWriting] = useState(false)

  useEffect(() => {
    let live = true
    fetch('/api/advisor')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const body = (await res.json()) as { report: unknown; ai: AiState; settings: Settings }
        if (live) setData({ report: parseAdvisorReport(body.report), ai: body.ai, settings: body.settings })
      })
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
  }, [])

  const write = useCallback(async () => {
    setWriting(true)
    try {
      const res = await fetch('/api/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: period.from, to: period.to }),
      })
      const body = (await res.json().catch(() => ({}))) as { report?: unknown; code?: string }
      if (!res.ok) {
        toast.error(body.code === 'too_soon' ? t('tooSoon') : t('writeFailed'))
        return
      }
      const report = parseAdvisorReport(body.report)
      if (report) setData((d) => (d ? { ...d, report } : d))
    } catch {
      toast.error(t('writeFailed'))
    } finally {
      setWriting(false)
    }
  }, [period.from, period.to, t])

  if (error) return <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
  if (!data) return <ReportSkeleton />

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-4">
        <AdviceCard data={data} period={period} writing={writing} onWrite={write} />
      </div>
      <div className="space-y-4">
        <AskCard report={data.report} ai={data.ai} />
        <WeeklyCard settings={data.settings} onSaved={(settings) => setData((d) => (d ? { ...d, settings } : d))} />
      </div>
    </div>
  )
}

function AdviceCard({ data, period, writing, onWrite }: { data: Loaded; period: Period; writing: boolean; onWrite: () => void }) {
  const t = useTranslations('Advisor')
  const format = useFormatter()
  const label = usePeriodLabel()
  const report = data.report
  const day = (d: string) => format.dateTime(new Date(`${d}T00:00:00`), { day: 'numeric', month: 'short' })

  const button = (
    <Button onClick={onWrite} disabled={writing} size="sm">
      {writing ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden /> : <Sparkles className="mr-1.5 size-4" aria-hidden />}
      {writing ? t('writing') : report ? t('rewrite') : t('write')}
    </Button>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-5 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        <CardAction className="print:hidden">{button}</CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground print:hidden">{t('writeHint', { period: label(period) })}</p>
        {data.ai !== 'ready' && (!report || report.ai) ? (
          <Notice>{t(`aiNotReady.${data.ai}`)}</Notice>
        ) : null}

        {!report ? (
          <div className="rounded-lg border border-dashed border-border px-6 py-10 text-center">
            <p className="font-medium text-foreground">{t('emptyTitle')}</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t('emptyBody')}</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {t('writtenAt', {
                  when: format.relativeTime(new Date(report.createdAt), new Date()),
                  from: day(report.from),
                  to: day(report.to),
                })}
              </span>
              {report.createdBy === null ? <Badge variant="secondary">{t('weeklyBadge')}</Badge> : null}
            </div>
            {report.from !== period.from || report.to !== period.to ? (
              <Notice>{t('otherPeriod', { from: day(report.from), to: day(report.to) })}</Notice>
            ) : null}
            {!report.ai && report.aiSkipped ? (
              <Notice
                action={
                  FIX_HREF[report.aiSkipped] ? (
                    <Link href={FIX_HREF[report.aiSkipped] as string} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                      {t(`fixAi.${report.aiSkipped}`)}
                    </Link>
                  ) : null
                }
              >
                {t(`skipped.${report.aiSkipped}`)}
              </Notice>
            ) : null}
            {report.summary ? (
              <section>
                <h3 className="text-sm font-medium text-foreground">{t('summary')}</h3>
                <p className="mt-1 text-sm leading-relaxed text-foreground">{report.summary}</p>
              </section>
            ) : null}
            <Tips report={report} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
      <span>{children}</span>
      {action}
    </div>
  )
}

const SEVERITY_STYLE: Record<Severity, { icon: typeof AlertTriangle; tone: string }> = {
  high: { icon: AlertTriangle, tone: 'text-status-serious' },
  medium: { icon: Eye, tone: 'text-status-warning' },
  good: { icon: ThumbsUp, tone: 'text-status-good' },
}

function useFinding() {
  const t = useTranslations('Advisor')
  const format = useFormatter()
  return useCallback(
    (s: Signal) => {
      const values = Object.fromEntries(
        Object.entries(s.values).map(([k, v]) => [k, typeof v === 'number' && !['days', 'count', 'failed', 'leads'].includes(k) ? format.number(v) : v]),
      )
      return {
        title: t(`signal.${s.kind}.title`, values),
        hint: s.kind === 'messages_failing' && !s.values.reason ? '' : t(`signal.${s.kind}.hint`, values),
        action: t(`signal.${s.kind}.action`),
      }
    },
    [t, format],
  )
}

function Tips({ report }: { report: Report }) {
  const t = useTranslations('Advisor')
  const bySignal = useMemo(() => new Map(report.signals.map((s) => [s.id, s])), [report.signals])
  const shown = new Set(report.tips.map((tip) => tip.signal))
  const others = report.signals.filter((s) => !shown.has(s.id))

  if (!report.signals.length) return <p className="rounded-md bg-status-good/10 px-3 py-2 text-sm text-status-good">{t('nothing')}</p>

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium text-foreground">{t('tipsTitle')}</h3>
      {!report.ai ? <p className="text-xs text-muted-foreground">{t('quickOnly')}</p> : null}
      <ol className="space-y-2">
        {report.tips.map((tip) => {
          const s = bySignal.get(tip.signal)
          return s ? <TipRow key={tip.signal} tip={tip} signal={s} /> : null
        })}
      </ol>
      {others.length ? (
        <details className="group rounded-lg border border-border">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
            {t('otherFindings', { count: others.length })}
          </summary>
          <ol className="space-y-2 px-3 pb-3">
            {others.map((s) => (
              <TipRow key={s.id} tip={{ signal: s.id }} signal={s} compact />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  )
}

function TipRow({ tip, signal, compact }: { tip: Tip; signal: Signal; compact?: boolean }) {
  const t = useTranslations('Advisor')
  const finding = useFinding()(signal)
  const style = SEVERITY_STYLE[signal.severity]
  const Icon = style.icon
  const written = !!tip.advice
  return (
    <li className={cn('flex gap-3 rounded-lg border border-border p-3', compact && 'border-dashed')}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', style.tone)} aria-label={t(`severity.${signal.severity}`)} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium text-foreground">{written && tip.title ? tip.title : finding.title}</p>
        {written ? <p className="text-sm text-foreground/90">{tip.advice}</p> : finding.hint ? <p className="text-sm text-muted-foreground">{finding.hint}</p> : null}
        {written ? <p className="text-xs text-muted-foreground">{t('theNumbers', { finding: finding.title })}</p> : null}
      </div>
      <Link href={signal.href} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0 self-start print:hidden')}>
        {finding.action}
      </Link>
    </li>
  )
}

// ------------------------------------------------------------
// Questions
// ------------------------------------------------------------

interface Turn {
  role: 'user' | 'assistant'
  content: string
}

function AskCard({ report, ai }: { report: Report | null; ai: AiState }) {
  const t = useTranslations('Advisor.ask')
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const reportId = report?.id ?? null

  // A new piece of advice starts a new conversation.
  const [forReport, setForReport] = useState(reportId)
  if (forReport !== reportId) {
    setForReport(reportId)
    setTurns([])
  }

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns.length])

  const ask = async (text: string) => {
    const q = text.trim()
    if (!q || busy || !reportId) return
    setBusy(true)
    setQuestion('')
    const history = turns
    setTurns((ts) => [...ts, { role: 'user', content: q }])
    try {
      const res = await fetch('/api/advisor/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportId, question: q, history }),
      })
      const body = (await res.json().catch(() => ({}))) as { answer?: string; code?: string; error?: string | null }
      if (res.ok && body.answer) {
        setTurns((ts) => [...ts, { role: 'assistant', content: body.answer as string }])
      } else {
        const known = ['no_ai', 'no_balance', 'blocked', 'no_advice'].includes(body.code ?? '')
        toast.error(body.code === 'blocked' && body.error ? body.error : known ? t(`errors.${body.code}`) : t('failed'))
        setTurns((ts) => ts.slice(0, -1))
        setQuestion(q)
      }
    } catch {
      toast.error(t('failed'))
      setTurns((ts) => ts.slice(0, -1))
      setQuestion(q)
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void ask(question)
  }

  const blocked = !reportId ? t('needAdvice') : ai !== 'ready' ? t(`errors.${ai}`) : null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageCircleQuestion className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {turns.length ? (
          <div className="max-h-96 space-y-3 overflow-y-auto" aria-live="polite">
            {turns.map((turn, i) => (
              <div key={i} className={cn('rounded-lg px-3 py-2 text-sm', turn.role === 'user' ? 'ml-6 bg-primary/10 text-foreground' : 'mr-6 bg-muted text-foreground')}>
                <p className="mb-0.5 text-xs font-medium text-muted-foreground">{turn.role === 'user' ? t('you') : t('advisor')}</p>
                <p className="whitespace-pre-wrap">{turn.content}</p>
              </div>
            ))}
            {busy ? (
              <p className="mr-6 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {t('thinking')}
              </p>
            ) : null}
            <div ref={end} />
          </div>
        ) : blocked ? null : (
          <div className="flex flex-wrap gap-1.5">
            {(['source', 'team', 'hinglish'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => void ask(t(`examples.${k}`))}
                disabled={busy}
                className="rounded-full border border-border px-2.5 py-1 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {t(`examples.${k}`)}
              </button>
            ))}
          </div>
        )}
        {blocked ? <p className="text-sm text-muted-foreground">{blocked}</p> : null}
        <form onSubmit={submit} className="space-y-2">
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value.slice(0, MAX_QUESTION))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void ask(question)
              }
            }}
            placeholder={t('placeholder')}
            rows={2}
            disabled={!!blocked || busy}
            aria-label={t('title')}
          />
          <Button type="submit" size="sm" className="w-full" disabled={!!blocked || busy || !question.trim()}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden /> : <Send className="mr-1.5 size-4" aria-hidden />}
            {busy ? t('thinking') : t('send')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

// ------------------------------------------------------------
// Weekly schedule
// ------------------------------------------------------------

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

function WeeklyCard({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const t = useTranslations('Advisor')
  const format = useFormatter()
  const [saving, setSaving] = useState(false)

  const save = async (next: Pick<Settings, 'weekly' | 'weekday' | 'hour'>) => {
    setSaving(true)
    try {
      const res = await fetch('/api/advisor/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      })
      const body = (await res.json().catch(() => ({}))) as { settings?: Settings }
      if (!res.ok || !body.settings) throw new Error('save failed')
      onSaved(body.settings)
      toast.success(t('weekly.saved'))
    } catch {
      toast.error(t('weekly.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const hourLabel = (h: number) => format.dateTime(new Date(2000, 0, 1, h), { hour: 'numeric', minute: '2-digit' })

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarClock className="size-4 text-primary" aria-hidden />
          {t('weekly.title')}
        </CardTitle>
        <CardDescription>{t('weekly.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="text-foreground">{t('weekly.switch')}</span>
          <Switch
            checked={settings.weekly}
            disabled={saving}
            onCheckedChange={(v) => void save({ weekly: v, weekday: settings.weekday, hour: settings.hour })}
          />
        </label>
        {settings.weekly ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{t('weekly.day')}</p>
                <Select value={String(settings.weekday)} onValueChange={(v) => void save({ weekly: true, weekday: Number(v), hour: settings.hour })} disabled={saving}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEKDAYS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {t(`weekday.${d}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{t('weekly.time')}</p>
                <Select value={String(settings.hour)} onValueChange={(v) => void save({ weekly: true, weekday: settings.weekday, hour: Number(v) })} disabled={saving}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {HOURS.map((h) => (
                      <SelectItem key={h} value={String(h)}>
                        {hourLabel(h)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {settings.nextRunAt ? (
              <p className="text-xs text-muted-foreground">
                {t('weekly.next', {
                  when: format.dateTime(new Date(settings.nextRunAt), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
                })}
              </p>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}

