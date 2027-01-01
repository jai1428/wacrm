'use client';

import { Loader2, PauseCircle, PlayCircle } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import type { Broadcast } from '@/types';

/**
 * Shown on a broadcast that broadcast safety (roadmap #63) paused: why it
 * stopped, what to change, and Resume. Resuming only counts what happens
 * from then on; if the problem is still there it pauses again.
 */
export function PausedBanner({
  broadcast,
  pendingCount,
  resuming,
  onResume,
  canResume,
}: {
  broadcast: Broadcast;
  pendingCount: number;
  resuming: boolean;
  onResume: () => void;
  canResume: boolean;
}) {
  const t = useTranslations('BroadcastSafety');
  const format = useFormatter();
  const reason = broadcast.pause_reason ?? 'failures';
  const d = broadcast.pause_detail ?? {};
  const num = (k: string) => Number(d[k] ?? 0);

  const facts: Record<string, string> = {
    meta_limit: t('fact.meta_limit', { count: num('count') }),
    quality: t('fact.quality', { quality: String(d.quality ?? '') }),
    template_quality: t('fact.template_quality', { quality: String(d.quality ?? '') }),
    opt_outs: t('fact.opt_outs', { count: num('count'), sent: num('sent'), percent: num('percent') }),
    failures: t('fact.failures', { count: num('count'), attempts: num('attempts'), percent: num('percent') }),
  };

  return (
    <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
        <div className="min-w-0 flex-1 space-y-2 text-sm">
          <p className="font-semibold text-foreground">{t(`title.${reason}`)}</p>
          <p className="text-foreground">{facts[reason]}</p>
          <div>
            <p className="font-medium text-foreground">{t('whatToDo')}</p>
            <p className="mt-0.5 text-muted-foreground">{t(`advice.${reason}`)}</p>
          </div>
          <p className="text-xs text-muted-foreground">
            {broadcast.paused_at ? t('pausedAt', { when: format.dateTime(new Date(broadcast.paused_at), { dateStyle: 'medium', timeStyle: 'short' }) }) : null}
            {pendingCount > 0 ? ` · ${t('waiting', { count: pendingCount })}` : ''}
          </p>
        </div>
        {canResume && pendingCount > 0 && (
          <Button size="sm" onClick={onResume} disabled={resuming} className="shrink-0">
            {resuming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
            {t('resume', { count: pendingCount })}
          </Button>
        )}
      </div>
      {canResume && pendingCount > 0 && <p className="mt-3 text-xs text-muted-foreground sm:pl-8">{t('resumeNote')}</p>}
    </div>
  );
}
