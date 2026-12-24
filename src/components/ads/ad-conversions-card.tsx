'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Plug, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { DISPOSITION_DOT, useDispositions } from '@/components/leads/lead-panel';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Settings {
  enabled: boolean;
  dataset_id: string | null;
  qualified_disposition_ids: string[];
  send_purchase: boolean;
  last_error: string | null;
  last_sent_at: string | null;
}

interface EventRow {
  id: string;
  event_name: 'QualifiedLead' | 'Purchase';
  value: number | string | null;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  last_error: string | null;
  created_at: string;
  contacts: { name: string | null; phone: string } | null;
}

const DEFAULTS: Settings = {
  enabled: false,
  dataset_id: null,
  qualified_disposition_ids: [],
  send_purchase: true,
  last_error: null,
  last_sent_at: null,
};

const STATUS_STYLE: Record<EventRow['status'], string> = {
  sent: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  failed: 'bg-red-500/10 text-red-700 dark:text-red-400',
  skipped: 'bg-muted text-muted-foreground',
};

/** Sends qualified leads and won deals from ad chats back to Meta. */
export function AdConversionsCard() {
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const dispositions = useDispositions();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(() => {
    if (!accountId) return;
    const db = createClient();
    db.from('ad_conversion_settings')
      .select('enabled, dataset_id, qualified_disposition_ids, send_purchase, last_error, last_sent_at')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => setSettings({ ...DEFAULTS, ...((data as Partial<Settings> | null) ?? {}) }));
    db.from('ad_conversion_events')
      .select('id, event_name, value, status, last_error, created_at, contacts(name, phone)')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data }) => setEvents((data ?? []) as unknown as EventRow[]));
  }, [accountId]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(patch: Partial<Settings>) {
    if (!accountId || !settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    const { error } = await createClient()
      .from('ad_conversion_settings')
      .upsert(
        {
          account_id: accountId,
          enabled: next.enabled,
          qualified_disposition_ids: next.qualified_disposition_ids,
          send_purchase: next.send_purchase,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'account_id' },
      );
    if (error) {
      toast.error("Couldn't save. Please try again.");
      load();
    }
  }

  async function connect() {
    setConnecting(true);
    try {
      const res = await fetch('/api/ads/conversions/connect', { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { datasetId?: string; error?: string };
      if (!res.ok) toast.error(body.error ?? "Couldn't connect to Meta.");
      else toast.success('Connected to Meta.');
    } finally {
      setConnecting(false);
      load();
    }
  }

  const toggleDisposition = (id: string) => {
    if (!settings) return;
    const has = settings.qualified_disposition_ids.includes(id);
    save({
      qualified_disposition_ids: has
        ? settings.qualified_disposition_ids.filter((x) => x !== id)
        : [...settings.qualified_disposition_ids, id],
    });
  };

  const connected = Boolean(settings?.dataset_id);
  const locked = !isAdmin || !connected;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Send results back to Meta</CardTitle>
        <CardDescription>
          Tell Meta which ad chats became real leads and sales (Conversions API), so it can show your ads to more people like them.
          Only chats that came from an ad in the last 28 days are sent.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!settings ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2 text-sm">
                {connected ? (
                  <>
                    <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                    <span className="text-foreground">Connected to Meta</span>
                    <span className="text-xs text-muted-foreground">Dataset {settings.dataset_id}</span>
                  </>
                ) : (
                  <>
                    <Plug className="size-4 text-muted-foreground" aria-hidden />
                    <span className="text-muted-foreground">Not connected. Uses your connected WhatsApp Business Account.</span>
                  </>
                )}
              </div>
              {isAdmin && (
                <Button size="sm" variant={connected ? 'outline' : 'default'} onClick={connect} disabled={connecting}>
                  {connecting && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                  {connected ? 'Reconnect' : 'Connect to Meta'}
                </Button>
              )}
            </div>

            {settings.last_error && (
              <p className="flex items-start gap-2 rounded-md bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {settings.last_error}
              </p>
            )}

            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">Send conversions</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {settings.last_sent_at
                    ? `Last sent ${new Date(settings.last_sent_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.`
                    : 'Nothing sent yet.'}{' '}
                  {!isAdmin && 'Only an owner or admin can change this.'}
                </p>
              </div>
              <Switch checked={settings.enabled} onCheckedChange={(v) => save({ enabled: v })} disabled={locked} aria-label="Send conversions" />
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-sm font-medium text-foreground">Qualified lead</p>
              <p className="text-xs text-muted-foreground">Sent once per lead when you set one of these outcomes.</p>
              <div className="flex flex-wrap gap-1.5">
                {(dispositions ?? []).map((d) => {
                  const on = settings.qualified_disposition_ids.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDisposition(d.id)}
                      disabled={locked}
                      aria-pressed={on}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-60',
                        on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <span className={cn('size-2 rounded-full', DISPOSITION_DOT[d.color] ?? DISPOSITION_DOT.gray)} aria-hidden />
                      {d.label}
                    </button>
                  );
                })}
                {dispositions && dispositions.length === 0 && <p className="text-xs text-muted-foreground">No outcomes set up yet.</p>}
              </div>
            </div>

            <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
              <div>
                <p className="text-sm font-medium text-foreground">Purchase</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Sent when a deal is won, with the deal value.</p>
              </div>
              <Switch
                checked={settings.send_purchase}
                onCheckedChange={(v) => save({ send_purchase: v })}
                disabled={locked}
                aria-label="Send purchases"
              />
            </div>

            {events.length > 0 && (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-sm font-medium text-foreground">Recent</p>
                <ul className="divide-y divide-border text-sm">
                  {events.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-foreground">
                          {e.event_name === 'Purchase' ? 'Purchase' : 'Qualified lead'}
                          <span className="text-muted-foreground"> · {e.contacts?.name || e.contacts?.phone || 'Contact'}</span>
                        </p>
                        {e.last_error && e.status !== 'sent' && <p className="truncate text-xs text-muted-foreground">{e.last_error}</p>}
                      </div>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs capitalize', STATUS_STYLE[e.status])}>{e.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
