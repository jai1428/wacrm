'use client'

import { useEffect, useState } from 'react'
import { Target as TargetIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { createClient } from '@/lib/supabase/client'
import { fetchAccountMembers, memberLabel } from '@/lib/account/members'
import { findTarget, progress, targetForPeriod, type Target, type TargetMetric } from '@/lib/reports/report'
import type { AccountMember } from '@/types'
import { cn } from '@/lib/utils'
import { useReportContext } from './report-context'

/** "62% of 40" with a bar. Nothing when there is no target. */
export function TargetProgress({
  actual,
  monthly,
  format = (v) => v.toLocaleString(),
  compact = false,
}: {
  actual: number
  monthly: number | null
  format?: (v: number) => string
  compact?: boolean
}) {
  const t = useTranslations('Reports.targets')
  const { period } = useReportContext()
  if (!monthly) return null
  const target = targetForPeriod(monthly, period.from, period.to)
  const pct = progress(actual, target) ?? 0
  const tone = pct >= 100 ? 'bg-status-good' : pct >= 70 ? 'bg-primary' : 'bg-status-serious'
  return (
    <div className={compact ? 'mt-0.5' : 'mt-1.5'}>
      <div className="text-xs text-muted-foreground tabular-nums">{t('ofTarget', { percent: pct, target: format(target) })}</div>
      {!compact ? (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={t('ofTarget', { percent: pct, target: format(target) })}>
          <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.min(pct, 100)}%` }} />
        </div>
      ) : null}
    </div>
  )
}

type Draft = Record<string, string>
const keyOf = (userId: string | null, metric: TargetMetric) => `${userId ?? 'ws'}:${metric}`

function draftFrom(targets: Target[]): Draft {
  const d: Draft = {}
  for (const x of targets) d[keyOf(x.userId, x.metric)] = String(x.monthly)
  return d
}

/** Owners and admins: monthly targets for the workspace and each teammate. */
export function TargetsButton({ currency }: { currency: string }) {
  const t = useTranslations('Reports.targets')
  const { targets, reloadTargets } = useReportContext()
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<AccountMember[]>([])
  const [draft, setDraft] = useState<Draft>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetchAccountMembers().then((m) => {
      if (!cancelled) setMembers(m.filter((x) => x.role !== 'viewer'))
    })
    return () => {
      cancelled = true
    }
  }, [open])

  const openDialog = () => {
    setDraft(draftFrom(targets))
    setOpen(true)
  }

  const field = (userId: string | null, metric: TargetMetric, label: string) => (
    <Input
      inputMode="decimal"
      value={draft[keyOf(userId, metric)] ?? ''}
      onChange={(e) => setDraft((d) => ({ ...d, [keyOf(userId, metric)]: e.target.value.replace(/[^\d.]/g, '') }))}
      placeholder={t('none')}
      aria-label={label}
      className="h-8 w-32 text-right tabular-nums"
    />
  )

  const save = async () => {
    const rows: { user: string | null; metric: TargetMetric }[] = [
      { user: null, metric: 'leads' },
      { user: null, metric: 'deals_won' },
      { user: null, metric: 'revenue' },
      ...members.flatMap((m) => [
        { user: m.user_id, metric: 'deals_won' as const },
        { user: m.user_id, metric: 'revenue' as const },
      ]),
    ]
    const changed = rows.filter(({ user, metric }) => {
      const next = Number(draft[keyOf(user, metric)] || 0)
      return next !== (findTarget(targets, metric, user) ?? 0)
    })
    if (changed.length === 0) {
      setOpen(false)
      return
    }
    setSaving(true)
    const db = createClient()
    for (const { user, metric } of changed) {
      const next = Number(draft[keyOf(user, metric)] || 0)
      const { error } = await db.rpc('set_report_target', { p_user: user, p_metric: metric, p_monthly: next || null })
      if (error) {
        console.error('[reports] set target failed:', error)
        toast.error(t('saveFailed'))
        setSaving(false)
        reloadTargets()
        return
      }
    }
    setSaving(false)
    setOpen(false)
    reloadTargets()
    toast.success(t('saved'))
  }

  return (
    <>
      <Button variant="outline" size="sm" className="print:hidden" onClick={openDialog}>
        <TargetIcon className="mr-1.5 size-4" aria-hidden />
        {t('button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description', { currency })}</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead />
                <TableHead className="text-right">{t('leads')}</TableHead>
                <TableHead className="text-right">{t('dealsWon')}</TableHead>
                <TableHead className="text-right">{t('revenue', { currency })}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">{t('workspace')}</TableCell>
                <TableCell className="text-right">{field(null, 'leads', `${t('workspace')}: ${t('leads')}`)}</TableCell>
                <TableCell className="text-right">{field(null, 'deals_won', `${t('workspace')}: ${t('dealsWon')}`)}</TableCell>
                <TableCell className="text-right">{field(null, 'revenue', `${t('workspace')}: ${t('revenue', { currency })}`)}</TableCell>
              </TableRow>
              {members.map((m) => (
                <TableRow key={m.user_id}>
                  <TableCell>{memberLabel(m)}</TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">—</TableCell>
                  <TableCell className="text-right">{field(m.user_id, 'deals_won', `${memberLabel(m)}: ${t('dealsWon')}`)}</TableCell>
                  <TableCell className="text-right">{field(m.user_id, 'revenue', `${memberLabel(m)}: ${t('revenue', { currency })}`)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-xs text-muted-foreground">{t('note')}</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              {t('cancel')}
            </Button>
            <Button onClick={save} disabled={saving}>
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
