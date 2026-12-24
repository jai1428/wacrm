'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { describeEvent } from '@/lib/leads/leads';
import type { ContactEvent } from '@/types';

/**
 * Everything that has happened to a lead, newest first. `refreshKey`
 * reloads it after the parent saves something.
 */
export function LeadHistory({ contactId, refreshKey = 0, limit = 50 }: { contactId: string; refreshKey?: number; limit?: number }) {
  const t = useTranslations('LeadHistory');
  const [events, setEvents] = useState<ContactEvent[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      createClient()
        .from('contact_events')
        .select('id, contact_id, actor_user_id, kind, detail, created_at')
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(limit),
      fetchAccountMembers(),
    ]).then(([ev, members]) => {
      if (cancelled) return;
      setEvents((ev.data ?? []) as ContactEvent[]);
      setNames(Object.fromEntries(members.map((m) => [m.user_id, memberLabel(m)])));
    });
    return () => {
      cancelled = true;
    };
  }, [contactId, refreshKey, limit]);

  if (events === null) return <Loader2 className="size-4 animate-spin text-primary" />;
  if (events.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('empty')}</p>;
  }

  return (
    <ol className="relative space-y-3 border-l border-border pl-4">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-primary/70" aria-hidden />
          <p className="text-xs text-foreground">{describeEvent(e, e.actor_user_id ? names[e.actor_user_id] ?? 'A teammate' : null)}</p>
          <p className="text-[10px] text-muted-foreground">
            {new Date(e.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        </li>
      ))}
    </ol>
  );
}
