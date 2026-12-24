'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Target } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { BroadcastRecipient } from '@/types';
import {
  FAILURE_REASONS,
  RETARGET_STORAGE_KEY,
  SEGMENTS,
  retargetRows,
  summariseResults,
  type ResultSegment,
  type RetargetHandoff,
} from '@/lib/broadcast-results';

const SHOWN_SEGMENTS: ResultSegment[] = ['replied', 'read_no_reply', 'delivered_not_read'];

function pct(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * Who engaged, who didn't, and why messages failed, with a button to
 * start a new broadcast to any group worth messaging again.
 */
export function BroadcastResults({
  broadcastName,
  recipients,
}: {
  broadcastName: string;
  recipients: BroadcastRecipient[];
}) {
  const router = useRouter();
  const results = useMemo(() => summariseResults(recipients), [recipients]);
  const t = useTranslations('BroadcastResults');
  const format = useFormatter();

  if (results.total === 0) return null;

  function retarget(label: string, group: BroadcastRecipient[]) {
    const rows = retargetRows(group);
    if (rows.length === 0) {
      toast.error(t('noPhone'));
      return;
    }
    const handoff: RetargetHandoff = { label, fromBroadcast: broadcastName, rows };
    try {
      sessionStorage.setItem(RETARGET_STORAGE_KEY, JSON.stringify(handoff));
    } catch {
      toast.error(t('prepareFailed'));
      return;
    }
    router.push('/broadcasts/new?retarget=1');
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium text-foreground">{t('engaged')}</h3>
          <p className="text-xs text-muted-foreground">
            {t('engagedCount', { count: format.number(results.engaged), pct: pct(results.engaged, results.total) })}
          </p>
        </div>
        <ul className="divide-y divide-border">
          {SHOWN_SEGMENTS.map((key) => {
            const group = results.segments[key];
            const seg = { ...SEGMENTS[key], label: t(`seg.${key}.label`), hint: t(`seg.${key}.hint`) };
            return (
              <li key={key} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-foreground">
                    {seg.label}{' '}
                    <span className="tabular-nums text-muted-foreground">
                      {format.number(group.length)} ({pct(group.length, results.total)}%)
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">{seg.hint}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={group.length === 0}
                  onClick={() => retarget(seg.label, group)}
                  className="shrink-0 border-border text-muted-foreground hover:bg-muted"
                >
                  <Target className="h-3.5 w-3.5" />
                  {t('retarget')}
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium text-foreground">{t('failed')}</h3>
          <p className="text-xs text-muted-foreground">
            {t('failedCount', { count: format.number(results.failedTotal), pct: pct(results.failedTotal, results.total) })}
          </p>
        </div>
        {results.failures.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('noFailed')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {results.failures.map(({ reason, recipients: group }) => {
              const info = { ...FAILURE_REASONS[reason], label: t(`fail.${reason}.label`), hint: t(`fail.${reason}.hint`) };
              return (
                <li key={reason} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-foreground">
                      {info.label}{' '}
                      <span className="tabular-nums text-muted-foreground">{format.number(group.length)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{info.hint}</p>
                  </div>
                  {info.retarget && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => retarget(t('failedLabel', { reason: info.label }), group)}
                      className="shrink-0 border-border text-muted-foreground hover:bg-muted"
                    >
                      <Target className="h-3.5 w-3.5" />
                      {t('retarget')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
