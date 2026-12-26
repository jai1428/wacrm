'use client';

// WhatsApp call history (roadmap #33): every incoming and outgoing call,
// with missed calls to call back.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Loader2, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { formatCallDuration } from '@/lib/calls/webhook';
import { cn } from '@/lib/utils';
import { requestCall } from './call-dock';

interface Row {
  id: string;
  direction: 'inbound' | 'outbound';
  status: string;
  conversation_id: string | null;
  customer_number: string | null;
  customer_name: string | null;
  duration_sec: number | null;
  error: string | null;
  created_at: string;
}

const PAGE = 50;

export function CallsPage() {
  const t = useTranslations('Calls');
  const format = useFormatter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(
    async (before?: string) => {
      let q = createClient()
        .from('whatsapp_calls')
        .select('id, direction, status, conversation_id, customer_number, customer_name, duration_sec, error, created_at')
        .order('created_at', { ascending: false })
        .limit(PAGE + 1);
      if (filter === 'missed') q = q.eq('direction', 'inbound').eq('status', 'missed');
      if (before) q = q.lt('created_at', before);
      const { data } = await q;
      const list = (data ?? []) as Row[];
      setMore(list.length > PAGE);
      setRows((prev) => (before && prev ? [...prev, ...list.slice(0, PAGE)] : list.slice(0, PAGE)));
    },
    [filter]
  );

  useEffect(() => {
    if (!accountId) return;
    void (async () => {
      await load();
    })();
  }, [accountId, load]);

  const label = (r: Row) => {
    if (r.status === 'completed') return r.direction === 'inbound' ? t('statusAnswered') : t('statusConnected');
    if (r.status === 'missed') return r.direction === 'inbound' ? t('statusMissed') : t('statusNoAnswer');
    if (r.status === 'rejected') return t('statusDeclined');
    if (r.status === 'failed') return t('statusFailed');
    return t('statusLive');
  };

  return (
    <div>
      <PageHeader icon={PhoneCall} title={t('title')} description={t('description')} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(['all', 'missed'] as const).map((f) => (
            <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} onClick={() => { setRows(null); setFilter(f); }}>
              {f === 'all' ? t('filterAll') : t('filterMissed')}
            </Button>
          ))}
        </div>
        {isAdmin && (
          <Link href="/settings?tab=whatsapp#calling" className="text-sm text-muted-foreground underline underline-offset-2">
            {t('settingsLink')}
          </Link>
        )}
      </div>
      <div className="mt-4 space-y-2">
        {!rows ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
          </div>
        ) : rows.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">{filter === 'missed' ? t('emptyMissed') : t('empty')}</CardContent>
          </Card>
        ) : (
          rows.map((r) => {
            const missed = r.status === 'missed' && r.direction === 'inbound';
            const Icon = missed ? PhoneMissed : r.direction === 'inbound' ? PhoneIncoming : PhoneOutgoing;
            const name = r.customer_name || (r.customer_number ? `+${r.customer_number}` : t('unknownCaller'));
            return (
              <Card key={r.id}>
                <CardContent className="flex flex-wrap items-center gap-3 py-3">
                  <Icon className={cn('h-4 w-4 shrink-0', missed ? 'text-destructive' : 'text-muted-foreground')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.direction === 'inbound' ? t('incoming') : t('outgoing')} · {label(r)}
                      {r.status === 'completed' && r.duration_sec ? ` · ${formatCallDuration(r.duration_sec)}` : ''}
                      {' · '}
                      {format.dateTime(new Date(r.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                    {r.error && <p className="text-xs text-amber-700 dark:text-amber-400">{r.error}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {r.conversation_id && (
                      <Button size="sm" variant="outline" onClick={() => requestCall(r.conversation_id!, name)}>
                        <PhoneCall className="mr-1.5 h-3.5 w-3.5" /> {t('callBack')}
                      </Button>
                    )}
                    {r.conversation_id && (
                      <Link href={`/inbox?c=${r.conversation_id}`} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
                        {t('openChat')}
                      </Link>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
        {rows && more && (
          <Button size="sm" variant="outline" onClick={() => void load(rows[rows.length - 1]?.created_at)}>
            {t('loadMore')}
          </Button>
        )}
      </div>
    </div>
  );
}
