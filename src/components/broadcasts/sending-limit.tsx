'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { dailyHeadroom, type PhoneHealth } from '@/lib/whatsapp/phone-health';

const QUALITY = {
  GREEN: { dot: 'bg-status-good', label: 'High quality', note: null },
  YELLOW: {
    dot: 'bg-status-warning',
    label: 'Medium quality',
    note: 'Some people are blocking or reporting your messages. Send only to people who expect to hear from you, or Meta may lower your limit.',
  },
  RED: {
    dot: 'bg-status-critical',
    label: 'Low quality',
    note: 'Meta has rated this number low. Pause marketing broadcasts until the rating recovers, or Meta may cut your limit or restrict the number.',
  },
  UNKNOWN: { dot: 'bg-muted-foreground/60', label: 'Not rated yet', note: null },
} as const;

function n(value: number) {
  return value.toLocaleString('en-IN');
}

/**
 * The sending number's quality rating and Meta's daily limit, with how
 * much of today's limit is used, shown before a broadcast is sent.
 */
export function SendingLimit({ recipients }: { recipients: number | null }) {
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
        <p className="font-medium text-destructive">WhatsApp isn&apos;t connected, so this broadcast can&apos;t be sent.</p>
        <Link href="/settings?tab=whatsapp" className="text-xs text-primary underline">
          Connect WhatsApp
        </Link>
      </div>
    );
  }

  if (health.state === 'unavailable') {
    return (
      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        Couldn&apos;t check your number&apos;s quality and daily limit with Meta just now. You can still send.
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
          Sending number{health.displayPhoneNumber ? ` ${health.displayPhoneNumber}` : ''}
        </p>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn('size-2 rounded-full', q.dot)} aria-hidden />
          {q.label}
        </span>
      </div>

      {room.perDay === null ? (
        <p className="text-xs text-muted-foreground">
          {health.limit?.kind === 'unlimited'
            ? 'No daily limit on how many people you can message.'
            : "Meta hasn't shared this number's daily limit yet."}
        </p>
      ) : (
        <div className="space-y-1">
          <div className="flex justify-between gap-3 text-xs">
            <span className="text-muted-foreground">
              Today&apos;s limit: {n(room.perDay)} people in 24 hours
            </span>
            <span className="tabular-nums text-foreground">
              {used === null ? 'usage unknown' : `about ${n(room.used)} used, ${n(room.left ?? 0)} left`}
            </span>
          </div>
          <div
            className="h-1.5 w-full rounded-full bg-muted"
            role="meter"
            aria-label="Daily limit used"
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
              This broadcast is {n(room.over)} over today&apos;s limit. Meta will refuse messages past the limit, and those
              recipients will show as failed. Send to a smaller audience now and the rest tomorrow.
            </p>
          )}
        </div>
      )}

      {q.note && <p className="text-xs text-muted-foreground">{q.note}</p>}
      <p className="text-xs text-muted-foreground">
        Meta counts each person once per 24 hours. Templates sent from outside Metawox aren&apos;t included.
      </p>
    </div>
  );
}
