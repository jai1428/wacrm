'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarClock, Send, Sparkles } from 'lucide-react';

import { nextOccurrence, scheduleProblem, toLocalInput } from '@/lib/broadcasts/schedule';
import { timeAdvice } from '@/lib/templates/send-time';
import { cn } from '@/lib/utils';
import { useSendTimeInsights } from '@/components/templates/send-time-insights';
import { Input } from '@/components/ui/input';

export type SendWhen = 'now' | 'later';

/** Reads a datetime-local value as a Date in the browser's time zone. */
export function parseLocalInput(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function ScheduleChoice({
  when,
  onWhenChange,
  value,
  onValueChange,
  disabled,
}: {
  when: SendWhen;
  onWhenChange: (w: SendWhen) => void;
  value: string;
  onValueChange: (v: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('BroadcastSchedule');
  const locale = useLocale();
  const { data } = useSendTimeInsights(when === 'later');
  const suggestions = useMemo(() => {
    if (!data) return [];
    const advice = timeAdvice(data.slots);
    return advice.windows.map((w) => nextOccurrence(w.dow, w.hour, data.timeZone)).sort((a, b) => a.getTime() - b.getTime());
  }, [data]);
  const fmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
    [locale],
  );
  const problem = when === 'later' ? scheduleProblem(parseLocalInput(value)) : null;
  // The allowed range, fixed when the picker opens.
  const [range] = useState(() => {
    const now = new Date().getTime();
    return { min: toLocalInput(new Date(now + 5 * 60_000)), max: toLocalInput(new Date(now + 60 * 86_400_000)) };
  });
  const { min, max } = range;

  const option = (w: SendWhen, icon: React.ReactNode, title: string, hint: string) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onWhenChange(w)}
      aria-pressed={when === w}
      className={cn(
        'flex flex-1 items-start gap-2 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        when === w ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
      )}
    >
      <span className="mt-0.5 text-primary">{icon}</span>
      <span>
        <span className="block font-medium text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-medium text-foreground">{t('title')}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {option('now', <Send className="size-4" aria-hidden />, t('now'), t('nowHint'))}
        {option('later', <CalendarClock className="size-4" aria-hidden />, t('later'), t('laterHint'))}
      </div>
      {when === 'later' ? (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-muted-foreground" htmlFor="broadcast-schedule-at">
            {t('at')}
          </label>
          <Input
            id="broadcast-schedule-at"
            type="datetime-local"
            value={value}
            min={min}
            max={max}
            disabled={disabled}
            onChange={(e) => onValueChange(e.target.value)}
            className="w-full sm:w-64"
            aria-invalid={problem !== null && value !== ''}
          />
          {suggestions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" aria-hidden />
                {t('suggested')}
              </span>
              {suggestions.map((d) => (
                <button
                  key={d.toISOString()}
                  type="button"
                  disabled={disabled}
                  onClick={() => onValueChange(toLocalInput(d))}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    value === toLocalInput(d) ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted/50',
                  )}
                >
                  {fmt.format(d)}
                </button>
              ))}
            </div>
          ) : null}
          {problem && value !== '' ? (
            <p className="text-xs text-status-critical">{t(`problem.${problem}`)}</p>
          ) : null}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">{t('serverNote')}</p>
    </div>
  );
}
