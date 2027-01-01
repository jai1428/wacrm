'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  PERIOD_PRESETS,
  addDays,
  customPeriod,
  presetPeriod,
  type Period,
  type PeriodPreset,
} from '@/lib/reports/period'

/** "1 Dec – 31 Dec 2026" in the viewer's language. */
export function usePeriodLabel() {
  const locale = useLocale()
  return (p: Pick<Period, 'from' | 'to'>) => {
    const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
    const f = new Intl.DateTimeFormat(locale, opts)
    const a = new Date(`${p.from}T00:00:00Z`)
    const b = new Date(`${p.to}T00:00:00Z`)
    if (p.from === p.to) return f.format(a)
    try {
      return f.formatRange(a, b)
    } catch {
      return `${f.format(a)} – ${f.format(b)}`
    }
  }
}

export function PeriodPicker({
  period,
  today,
  onChange,
}: {
  period: Period
  today: string
  onChange: (p: Period) => void
}) {
  const t = useTranslations('Reports.period')
  const label = usePeriodLabel()
  const [editing, setEditing] = useState(period.preset === 'custom')
  const [from, setFrom] = useState(period.from)
  const [to, setTo] = useState(period.to)
  const custom = customPeriod(from, to, today)

  const choose = (v: PeriodPreset) => {
    if (v === 'custom') {
      setFrom(period.from)
      setTo(period.to)
      setEditing(true)
      return
    }
    setEditing(false)
    onChange(presetPeriod(v, today))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={editing ? 'custom' : period.preset} onValueChange={(v) => choose(v as PeriodPreset)}>
        <SelectTrigger className="w-44" aria-label={t('label')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PERIOD_PRESETS.map((p) => (
            <SelectItem key={p} value={p}>
              {t(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {editing ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (custom) onChange(custom)
          }}
        >
          <Input
            type="date"
            value={from}
            max={to || today}
            min={to ? addDays(to, -365) : undefined}
            onChange={(e) => setFrom(e.target.value)}
            aria-label={t('from')}
            className="w-40"
          />
          <Input
            type="date"
            value={to}
            min={from || undefined}
            max={today}
            onChange={(e) => setTo(e.target.value)}
            aria-label={t('to')}
            className="w-40"
          />
          <Button type="submit" size="sm" disabled={!custom}>
            {t('apply')}
          </Button>
          {!custom && from && to ? <span className="text-xs text-muted-foreground">{t('invalid')}</span> : null}
        </form>
      ) : (
        <span className="text-sm text-muted-foreground tabular-nums">{label(period)}</span>
      )}
    </div>
  )
}
