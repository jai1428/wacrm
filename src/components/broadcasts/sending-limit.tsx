'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { dailyHeadroom, type PhoneHealth } from '@/lib/whatsapp/phone-health';

const QUALITY = {
  GREEN: { dot: 'bg-status-good', note: false },
  YELLOW: { dot: 'bg-status-warning', note: true },
  RED: { dot: 'bg-status-critical', note: true },
  UNKNOWN: { dot: 'bg-muted-foreground/60', note: false },
} as const;

/**
 * The sending number's quality rating and Meta's daily limit, with how
 * much of today's limit is used, shown before a broadcast is sent.
 */
export function SendingLimit({ recipients }: { recipients: number | null }) {
  const t = useTranslations('SendingLimit');
  const format = useFormatter();
  const n = (value: number) => format.number(value);
  const [health, setHealth] = useState<PhoneHealth | null>(null);
  const [used, setUsed] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/whatsapp/health')
      .then((r) => (r.ok ? (r.json() as Promise<PhoneHealth>) : null))
      .then((d) => !cancelled && setHealth(d))
      .catch(() => {});
    fetch('/api/whatsapp/daily-usage', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setUsed(typeof d?.reached24h === 'number' ? d.reached24h : null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!health) return null;

  if (health.state === 'disconnected') {
    return (
      <div className="border-t border-border pt-3 text-sm">
        <p className="font-medium text-destructive">{t('disconnected')}</p>
        <Link href="/settings?tab=whatsapp" className="text-xs text-primary underline">
          {t('connect')}
        </Link>
      </div>
    );
  }

  if (health.state === 'unavailable') {
    return (
      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        {t('unavailable')}
      </p>
    );
  }

  const q = QUALITY[health.quality];
  const room = dailyHeadroom(health.limit, used, recipients ?? 0);
  const pct = room.perDay ? Math.min(100, Math.round((room.used / room.perDay) * 100)) : 0;

  return (
    <div className="space-y-2 border-t border-border pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-foreground">
          {health.displayPhoneNumber ? t('number', { phone: health.displayPhoneNumber }) : t('numberNoPhone')}
        </p>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn('size-2 rounded-full', q.dot)} aria-hidden />
          {t(`quality.${health.quality}`)}
        </span>
      </div>

      {room.perDay === null ? (
        <p className="text-xs text-muted-foreground">
          {health.limit?.kind === 'unlimited'
            ? t('unlimited')
            : t('noLimit')}
        </p>
      ) : (
        <div className="space-y-1">
          <div className="flex justify-between gap-3 text-xs">
            <span className="text-muted-foreground">
              {t('limit', { count: n(room.perDay) })}
            </span>
            <span className="tabular-nums text-foreground">
              {used === null ? t('usageUnknown') : t('usage', { used: n(room.used), left: n(room.left ?? 0) })}
            </span>
          </div>
          <div
            className="h-1.5 w-full rounded-full bg-muted"
            role="meter"
            aria-label={t('meter')}
            aria-valuemin={0}
            aria-valuemax={room.perDay}
            aria-valuenow={room.used}
          >
            <div
              className={cn(
                'h-1.5 rounded-full',
                pct >= 90 ? 'bg-status-critical' : pct >= 70 ? 'bg-status-warning' : 'bg-primary',
              )}
              style={{ width: `${pct}%` }}
            />
          </div>
          {recipients !== null && room.over > 0 && (
            <p className="text-xs font-medium text-destructive">
              {t('over', { count: n(room.over) })}
            </p>
          )}
        </div>
      )}

      {q.note && <p className="text-xs text-muted-foreground">{t(`note.${health.quality as 'YELLOW' | 'RED'}`)}</p>}
      <p className="text-xs text-muted-foreground">
        {t('counts')}
      </p>
    </div>
  );
}
