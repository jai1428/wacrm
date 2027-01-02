'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Bell, CalendarClock, History, Mail, MessageCircle, Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/hooks/use-auth'
import { fetchAccountMembers, memberLabel } from '@/lib/account/members'
import { browserTimeZone } from '@/lib/dashboard/overview'
import { DIGEST_FREQUENCIES, digestTemplateVariables, parsePhoneList, type DigestFrequency, EVENING_FROM_HOUR } from '@/lib/reports/digest'
import { createClient } from '@/lib/supabase/client'
import type { AccountMember } from '@/types'
import { cn } from '@/lib/utils'

interface Digest {
  id: string
  name: string
  frequency: DigestFrequency
  send_hour: number
  weekday: number
  month_day: number
  time_zone: string
  recipients: string[]
  notify: boolean
  email: boolean
  whatsapp: boolean
  whatsapp_numbers: string[]
  whatsapp_template_id: string | null
  active: boolean
  next_run_at: string | null
  last_run_at: string | null
  last_status: string | null
}

interface Run {
  id: string
  period_from: string
  period_to: string
  channel: 'notify' | 'email' | 'whatsapp'
  target: string
  status: 'sent' | 'failed' | 'skipped'
  detail: string | null
  manual: boolean
  created_at: string
}

interface TemplateOption {
  id: string
  name: string
  language: string | null
  variables: number
}

const COLUMNS = 'id, name, frequency, send_hour, weekday, month_day, time_zone, recipients, notify, email, whatsapp, whatsapp_numbers, whatsapp_template_id, active, next_run_at, last_run_at, last_status'
const HOURS = Array.from({ length: 24 }, (_, h) => h)
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]
const MONTH_DAYS = Array.from({ length: 28 }, (_, d) => d + 1)

type Draft = Omit<Digest, 'id' | 'next_run_at' | 'last_run_at' | 'last_status' | 'whatsapp_numbers'> & { id?: string; numbers: string }

function blank(timeZone: string, me: string | undefined): Draft {
  return {
    name: '',
    frequency: 'daily',
    send_hour: 9,
    weekday: 1,
    month_day: 1,
    time_zone: timeZone,
    recipients: me ? [me] : [],
    notify: true,
    email: false,
    whatsapp: false,
    numbers: '',
    whatsapp_template_id: null,
    active: true,
  }
}

const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`

/** Owners and admins: daily, weekly or monthly report digests. */
export function DigestsButton() {
  const t = useTranslations('Reports.digests')
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" size="sm" className="print:hidden" onClick={() => setOpen(true)}>
        <CalendarClock className="mr-1.5 size-4" aria-hidden />
        {t('button')}
      </Button>
      {open ? <DigestsDialog onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function DigestsDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('Reports.digests')
  const format = useFormatter()
  const { user } = useAuth()
  const [digests, setDigests] = useState<Digest[] | null>(null)
  const [members, setMembers] = useState<AccountMember[]>([])
  const [templates, setTemplates] = useState<TemplateOption[]>([])
  const [emailOn, setEmailOn] = useState<boolean | null>(null)
  const [reportTz, setReportTz] = useState<string | null>(null)
  const [view, setView] = useState<{ kind: 'list' } | { kind: 'edit'; draft: Draft } | { kind: 'history'; digest: Digest }>({ kind: 'list' })
  const [deleting, setDeleting] = useState<Digest | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await createClient().from('report_digests').select(COLUMNS).order('created_at')
    if (error) {
      console.error('[reports] digests failed:', error)
      toast.error(t('loadFailed'))
    }
    setDigests((data ?? []) as Digest[])
  }, [t])

  useEffect(() => {
    const db = createClient()
    // Everything the dialog needs, loaded once when it opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
    fetchAccountMembers().then(setMembers).catch(() => setMembers([]))
    db.from('message_templates')
      .select('id, name, language, status, body_text, header_type, header_content, buttons')
      .order('name')
      .then(({ data }) => {
        const rows = (data ?? []) as { id: string; name: string; language: string | null; status: string | null; body_text: string; header_type: string | null; header_content: string | null; buttons: { type: string; url?: string }[] | null }[]
        setTemplates(
          rows.flatMap((r) => {
            const variables = digestTemplateVariables(r)
            return variables ? [{ id: r.id, name: r.name, language: r.language, variables }] : []
          }),
        )
      })
    db.from('report_settings').select('time_zone').maybeSingle().then(({ data }) => setReportTz((data?.time_zone as string | undefined) ?? null))
    fetch('/api/reports/digests/setup')
      .then((r) => (r.ok ? r.json() : { email: false }))
      .then((j: { email?: boolean }) => setEmailOn(j.email === true))
      .catch(() => setEmailOn(false))
  }, [load])

  const schedule = (d: Pick<Digest, 'frequency' | 'send_hour' | 'weekday' | 'month_day'>) => {
    const time = hourLabel(d.send_hour)
    if (d.frequency === 'weekly') return t('scheduleWeekly', { day: t(`weekday.${d.weekday}`), time })
    if (d.frequency === 'monthly') return t('scheduleMonthly', { day: d.month_day, time })
    return t('scheduleDaily', { time })
  }
  const when = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

  const toggle = async (d: Digest, active: boolean) => {
    setBusy(d.id)
    const { error } = await createClient().from('report_digests').update({ active }).eq('id', d.id)
    setBusy(null)
    if (error) toast.error(t('saveFailed'))
    void load()
  }

  const sendNow = async (d: Digest) => {
    setBusy(d.id)
    try {
      const res = await fetch(`/api/reports/digests/${d.id}/send`, { method: 'POST' })
      const body = (await res.json().catch(() => ({}))) as { summary?: string; error?: string }
      if (!res.ok) toast.error(body.error || t('sendFailed'))
      else toast.success(t('sentToast', { summary: body.summary ?? '' }))
    } catch {
      toast.error(t('sendFailed'))
    }
    setBusy(null)
    void load()
  }

  const remove = async (d: Digest) => {
    const { error } = await createClient().from('report_digests').delete().eq('id', d.id)
    setDeleting(null)
    if (error) toast.error(t('deleteFailed'))
    else toast.success(t('deletedToast', { name: d.name }))
    void load()
  }

  const editDraft = (d: Digest): Draft => ({ ...d, numbers: d.whatsapp_numbers.join('\n') })
  const defaultTz = reportTz ?? browserTimeZone() ?? 'Asia/Kolkata'

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {view.kind === 'list' ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('description')}</DialogDescription>
            </DialogHeader>
            {digests == null ? (
              <p className="text-sm text-muted-foreground">{t('loading')}</p>
            ) : digests.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-sm text-muted-foreground">{t('empty')}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {digests.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-start gap-3 p-3">
                    <Switch checked={d.active} disabled={busy === d.id} onCheckedChange={(v) => void toggle(d, v)} aria-label={t('activeLabel', { name: d.name })} className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{d.name}</span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          {d.notify ? <Bell className="size-3.5" aria-label={t('channel.notify')} /> : null}
                          {d.email ? <Mail className="size-3.5" aria-label={t('channel.email')} /> : null}
                          {d.whatsapp ? <MessageCircle className="size-3.5" aria-label={t('channel.whatsapp')} /> : null}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {schedule(d)} · {d.time_zone} · {t('recipientsCount', { count: d.recipients.length + (d.whatsapp ? d.whatsapp_numbers.length : 0) })}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {d.active ? t('next', { when: when(d.next_run_at) }) : t('paused')}
                        {d.last_run_at ? ` · ${t('last', { when: when(d.last_run_at), status: d.last_status ?? '' })}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" disabled={busy === d.id} onClick={() => void sendNow(d)}>
                        <Send className="mr-1.5 size-4" aria-hidden />
                        {t('sendNow')}
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={t('history')} onClick={() => setView({ kind: 'history', digest: d })}>
                        <History className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={t('edit')} onClick={() => setView({ kind: 'edit', draft: editDraft(d) })}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={t('delete')} onClick={() => setDeleting(d)}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {t('close')}
              </Button>
              <Button onClick={() => setView({ kind: 'edit', draft: { ...blank(defaultTz, user?.id), name: t('defaultName') } })} disabled={(digests?.length ?? 0) >= 20}>
                <Plus className="mr-1.5 size-4" aria-hidden />
                {t('new')}
              </Button>
            </DialogFooter>
          </>
        ) : view.kind === 'edit' ? (
          <DigestEditor
            draft={view.draft}
            members={members}
            templates={templates}
            emailOn={emailOn}
            onBack={() => setView({ kind: 'list' })}
            onSaved={() => {
              setView({ kind: 'list' })
              void load()
            }}
          />
        ) : (
          <DigestHistory digest={view.digest} onBack={() => setView({ kind: 'list' })} />
        )}
      </DialogContent>

      <AlertDialog open={deleting != null} onOpenChange={(o) => (!o ? setDeleting(null) : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteTitle', { name: deleting?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => (deleting ? void remove(deleting) : null)}>{t('delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}

function DigestEditor({
  draft: initial,
  members,
  templates,
  emailOn,
  onBack,
  onSaved,
}: {
  draft: Draft
  members: AccountMember[]
  templates: TemplateOption[]
  emailOn: boolean | null
  onBack: () => void
  onSaved: () => void
}) {
  const t = useTranslations('Reports.digests')
  const { accountId, user } = useAuth()
  const [d, setD] = useState<Draft>(initial)
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const phones = useMemo(() => parsePhoneList(d.numbers), [d.numbers])
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
    } catch {
      return []
    }
  }, [])

  const problems: string[] = []
  if (!d.name.trim()) problems.push(t('needName'))
  if (!d.notify && !d.email && !d.whatsapp) problems.push(t('needChannel'))
  if ((d.notify || d.email) && !d.recipients.length && !d.whatsapp) problems.push(t('needRecipients'))
  if (d.whatsapp && !phones.numbers.length) problems.push(t('needNumbers'))
  if (d.whatsapp && phones.invalid.length) problems.push(t('badNumbers', { numbers: phones.invalid.join(', ') }))
  if (d.whatsapp && !d.whatsapp_template_id) problems.push(t('needTemplate'))
  if (phones.numbers.length > 10) problems.push(t('tooManyNumbers'))

  const save = async () => {
    if (problems.length || !accountId || !user) return
    setSaving(true)
    const row = {
      name: d.name.trim().slice(0, 80),
      frequency: d.frequency,
      send_hour: d.send_hour,
      weekday: d.weekday,
      month_day: d.month_day,
      time_zone: d.time_zone.trim() || 'Asia/Kolkata',
      recipients: d.recipients,
      notify: d.notify,
      email: d.email,
      whatsapp: d.whatsapp,
      whatsapp_numbers: d.whatsapp ? phones.numbers : [],
      whatsapp_template_id: d.whatsapp ? d.whatsapp_template_id : null,
      active: d.active,
    }
    const db = createClient()
    const { error } = d.id
      ? await db.from('report_digests').update(row).eq('id', d.id)
      : await db.from('report_digests').insert({ ...row, account_id: accountId, created_by: user.id })
    setSaving(false)
    if (error) {
      toast.error(error.message.includes('time zone') ? t('badTimeZone') : error.message.includes('up to 20') ? t('limit') : t('saveFailed'))
      return
    }
    toast.success(t('savedToast', { name: row.name }))
    onSaved()
  }

  const toggleRecipient = (id: string, on: boolean) =>
    set('recipients', on ? [...new Set([...d.recipients, id])] : d.recipients.filter((r) => r !== id))

  return (
    <>
      <DialogHeader>
        <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
          <ArrowLeft className="mr-1.5 size-4" aria-hidden />
          {t('back')}
        </Button>
        <DialogTitle>{d.id ? t('editTitle') : t('newTitle')}</DialogTitle>
        <DialogDescription>{t('editorDescription')}</DialogDescription>
      </DialogHeader>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="digest-name">{t('name')}</Label>
          <Input id="digest-name" value={d.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">{t('when')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={d.frequency} onValueChange={(v) => set('frequency', v as DigestFrequency)}>
              <SelectTrigger className="w-36" aria-label={t('frequencyLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DIGEST_FREQUENCIES.map((f) => (
                  <SelectItem key={f} value={f}>
                    {t(`frequency.${f}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {d.frequency === 'weekly' ? (
              <Select value={String(d.weekday)} onValueChange={(v) => set('weekday', Number(v))}>
                <SelectTrigger className="w-36" aria-label={t('weekdayLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WEEKDAYS.map((w) => (
                    <SelectItem key={w} value={String(w)}>
                      {t(`weekday.${w}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {d.frequency === 'monthly' ? (
              <Select value={String(d.month_day)} onValueChange={(v) => set('month_day', Number(v))}>
                <SelectTrigger className="w-36" aria-label={t('monthDayLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTH_DAYS.map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {t('monthDay', { day: m })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <Select value={String(d.send_hour)} onValueChange={(v) => set('send_hour', Number(v))}>
              <SelectTrigger className="w-28" aria-label={t('timeLabel')}>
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
            <Input
              value={d.time_zone}
              onChange={(e) => set('time_zone', e.target.value)}
              list="digest-zones"
              aria-label={t('timeZoneLabel')}
              className="w-52"
            />
            <datalist id="digest-zones">
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(d.frequency === 'daily' && d.send_hour >= EVENING_FROM_HOUR ? 'covers.dailyEvening' : `covers.${d.frequency}`)}
          </p>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">{t('recipients')}</legend>
          <p className="text-xs text-muted-foreground">{t('recipientsHint')}</p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {members.map((m) => (
              <label key={m.user_id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={d.recipients.includes(m.user_id)} onCheckedChange={(v) => toggleRecipient(m.user_id, v === true)} />
                <span className="truncate">{memberLabel(m)}</span>
                <Badge variant="outline" className="ml-auto shrink-0 text-[10px]">
                  {t(`role.${m.role}`)}
                </Badge>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-foreground">{t('channels')}</legend>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={d.notify} onCheckedChange={(v) => set('notify', v === true)} className="mt-0.5" />
            <span>
              {t('channel.notify')}
              <span className="block text-xs text-muted-foreground">{t('notifyHint')}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={d.email} onCheckedChange={(v) => set('email', v === true)} className="mt-0.5" />
            <span>
              {t('channel.email')}
              <span className={cn('block text-xs', emailOn === false ? 'text-status-serious' : 'text-muted-foreground')}>
                {emailOn === false ? t('emailOff') : t('emailHint')}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={d.whatsapp} onCheckedChange={(v) => set('whatsapp', v === true)} className="mt-0.5" />
            <span>
              {t('channel.whatsapp')}
              <span className="block text-xs text-muted-foreground">{t('whatsappHint')}</span>
            </span>
          </label>
          {d.whatsapp ? (
            <div className="ml-6 space-y-3 rounded-lg border border-border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="digest-numbers">{t('numbers')}</Label>
                <Textarea id="digest-numbers" rows={3} value={d.numbers} onChange={(e) => set('numbers', e.target.value)} placeholder="+91 98765 43210" />
                <p className="text-xs text-muted-foreground">{t('numbersHint')}</p>
              </div>
              <div className="space-y-1.5">
                <Label>{t('template')}</Label>
                {templates.length ? (
                  <Select value={d.whatsapp_template_id ?? ''} onValueChange={(v) => set('whatsapp_template_id', v || null)}>
                    <SelectTrigger className="w-full" aria-label={t('template')}>
                      <SelectValue placeholder={t('templatePlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {templates.map((x) => (
                        <SelectItem key={x.id} value={x.id}>
                          {x.name}
                          {x.language ? ` (${x.language})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-xs text-status-serious">{t('noTemplates')}</p>
                )}
                <p className="text-xs text-muted-foreground">{t('templateHint')}</p>
              </div>
            </div>
          ) : null}
        </fieldset>

        <label className="flex items-center gap-2 text-sm">
          <Switch checked={d.active} onCheckedChange={(v) => set('active', v)} />
          {t('activeToggle')}
        </label>

        {problems.length ? (
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-status-serious">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onBack}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={saving || problems.length > 0}>
            {t('save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function DigestHistory({ digest, onBack }: { digest: Digest; onBack: () => void }) {
  const t = useTranslations('Reports.digests')
  const format = useFormatter()
  const [runs, setRuns] = useState<Run[] | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .from('report_digest_runs')
      .select('id, period_from, period_to, channel, target, status, detail, manual, created_at')
      .eq('digest_id', digest.id)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data }) => {
        if (!cancelled) setRuns((data ?? []) as Run[])
      })
    return () => {
      cancelled = true
    }
  }, [digest.id])

  const tone: Record<Run['status'], string> = { sent: 'text-status-good', failed: 'text-status-serious', skipped: 'text-muted-foreground' }
  return (
    <>
      <DialogHeader>
        <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
          <ArrowLeft className="mr-1.5 size-4" aria-hidden />
          {t('back')}
        </Button>
        <DialogTitle>{t('historyTitle', { name: digest.name })}</DialogTitle>
        <DialogDescription>{t('historyDescription')}</DialogDescription>
      </DialogHeader>
      {runs == null ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : runs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('historyEmpty')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('col.sent')}</TableHead>
              <TableHead>{t('col.period')}</TableHead>
              <TableHead>{t('col.channel')}</TableHead>
              <TableHead>{t('col.to')}</TableHead>
              <TableHead>{t('col.result')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap text-xs">
                  {format.dateTime(new Date(r.created_at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {r.manual ? <span className="ml-1 text-muted-foreground">({t('manual')})</span> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap text-xs tabular-nums">
                  {r.period_from === r.period_to ? r.period_from : `${r.period_from} – ${r.period_to}`}
                </TableCell>
                <TableCell className="text-xs">{t(`channel.${r.channel}`)}</TableCell>
                <TableCell className="max-w-40 truncate text-xs">{r.target}</TableCell>
                <TableCell className="text-xs">
                  <span className={tone[r.status]}>{t(`status.${r.status}`)}</span>
                  {r.detail ? <span className="block text-muted-foreground">{r.detail}</span> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  )
}
