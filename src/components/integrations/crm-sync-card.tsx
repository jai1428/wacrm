'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Unplug, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CRM_PROVIDERS, ZOHO_REGIONS, type CrmProvider } from '@/lib/crm/providers';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Conn {
  provider: CrmProvider;
  settings: Record<string, unknown>;
  sync_contacts: boolean;
  log_messages: boolean;
  contacts_cursor: string;
  synced_count: number;
  notes_count: number;
  last_sync_at: string | null;
  last_error: string | null;
  connected_at: string;
}

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Connect one CRM and keep contacts and chats in it (roadmap #30). */
export function CrmSyncCard({ accountId }: { accountId: string }) {
  const [conn, setConn] = useState<Conn | null | undefined>(undefined);
  const [provider, setProvider] = useState<CrmProvider>('hubspot');
  const [f, setF] = useState<Record<string, string>>({ region: 'in', module: 'Leads', host: '' });
  const [busy, setBusy] = useState(false);
  const t = useTranslations('CrmSync');
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  const load = useCallback(async () => {
    const { data } = await createClient()
      .from('crm_connections')
      .select('provider, settings, sync_contacts, log_messages, contacts_cursor, synced_count, notes_count, last_sync_at, last_error, connected_at')
      .eq('account_id', accountId)
      .maybeSingle();
    setConn((data as Conn | null) ?? null);
  }, [accountId]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function connect() {
    setBusy(true);
    try {
      const res = await fetch('/api/connections/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, ...f }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? t('connectFailed'));
        return;
      }
      setF({ region: 'in', module: 'Leads', host: '' });
      toast.success(t('connected'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function patch(body: Record<string, unknown>, done: string) {
    const res = await fetch('/api/connections/crm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) toast.error(t('changeFailed'));
    else toast.success(done);
    await load();
  }

  async function disconnect() {
    if (!window.confirm(t('disconnectConfirm'))) return;
    const res = await fetch('/api/connections/crm', { method: 'DELETE' });
    if (!res.ok) toast.error(t('disconnectFailed'));
    await load();
  }

  const label = (p: CrmProvider) => CRM_PROVIDERS.find((x) => x.id === p)?.label ?? p;
  const backfillQueued = !!conn && new Date(conn.contacts_cursor).getFullYear() < 2001;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {conn === undefined ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : conn ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {t('connectedTo', { provider: label(conn.provider) })}
                  {conn.provider === 'zoho' && ` (${conn.settings.module === 'Contacts' ? t('contacts') : t('leads')})`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('since', { date: when(conn.connected_at) })} · {t('syncedCount', { count: conn.synced_count })} · {t('notesCount', { count: conn.notes_count })}
                  {' · '}
                  {conn.last_sync_at ? t('lastRun', { date: when(conn.last_sync_at) }) : t('firstRunSoon')}
                </p>
              </div>
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-red-600" onClick={disconnect}>
                <Unplug className="size-3.5" aria-hidden />
                {t('disconnect')}
              </Button>
            </div>
            {conn.last_error && <p className="rounded-md bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">{t('lastRunError', { error: conn.last_error })}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                <span>
                  <span className="block text-sm font-medium text-foreground">{t('syncContacts')}</span>
                  <span className="block text-xs text-muted-foreground">{t('syncContactsHint')}</span>
                </span>
                <Switch checked={conn.sync_contacts} onCheckedChange={(v) => patch({ sync_contacts: v }, v ? t('contactSyncOn') : t('contactSyncOff'))} aria-label={t('syncContacts')} />
              </label>
              <label className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                <span>
                  <span className="block text-sm font-medium text-foreground">{t('saveNotes')}</span>
                  <span className="block text-xs text-muted-foreground">{t('saveNotesHint')}</span>
                </span>
                <Switch checked={conn.log_messages} onCheckedChange={(v) => patch({ log_messages: v }, v ? t('notesOn') : t('notesOff'))} aria-label={t('saveNotes')} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={backfillQueued || !conn.sync_contacts} onClick={() => patch({ backfill: true }, t('backfillQueued'))}>
                <RefreshCw className="size-3.5" aria-hidden />
                {backfillQueued ? t('backfillSending') : t('backfill')}
              </Button>
              <span className="text-xs text-muted-foreground">{t('backfillHint')}</span>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="CRM">
              {CRM_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={provider === p.id}
                  onClick={() => setProvider(p.id)}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-sm',
                    provider === p.id ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {provider === 'hubspot' && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                  <li>{t('hubspot1')}</li>
                  <li>{t('hubspot2')}</li>
                  <li>{t('hubspot3')}</li>
                </ol>
                <div className="space-y-1.5">
                  <Label htmlFor="crm-hs">{t('accessKey')}</Label>
                  <Input id="crm-hs" type="password" autoComplete="new-password" value={f.access ?? ''} placeholder="pat-na1-…" onChange={(e) => set('access', e.target.value)} />
                </div>
              </div>
            )}

            {provider === 'zoho' && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                  <li>{t('zoho1')}</li>
                  <li>{t('zoho2')}</li>
                  <li>{t.rich('zoho3', { code: (c) => <code className="rounded bg-muted px-1 text-xs">{c}</code> })}</li>
                </ol>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zr">{t('dataCentre')}</Label>
                    <select id="crm-zr" className={selectCls} value={f.region} onChange={(e) => set('region', e.target.value)}>
                      {ZOHO_REGIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zm">{t('addAs')}</Label>
                    <select id="crm-zm" className={selectCls} value={f.module} onChange={(e) => set('module', e.target.value)}>
                      <option value="Leads">{t('leads')}</option>
                      <option value="Contacts">{t('contacts')}</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zi">{t('clientId')}</Label>
                    <Input id="crm-zi" autoComplete="off" value={f.client_id ?? ''} onChange={(e) => set('client_id', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zs">{t('clientSecret')}</Label>
                    <Input id="crm-zs" type="password" autoComplete="new-password" value={f.client_key ?? ''} onChange={(e) => set('client_key', e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="crm-zc">{t('grantCode')}</Label>
                    <Input id="crm-zc" type="password" autoComplete="new-password" value={f.code ?? ''} onChange={(e) => set('code', e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {provider === 'leadsquared' && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                  <li>{t('lsq1')}</li>
                  <li>{t('lsq2')}</li>
                </ol>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-lh">{t('apiHost')}</Label>
                    <Input id="crm-lh" autoComplete="off" value={f.host ?? ''} placeholder="api-in21.leadsquared.com" onChange={(e) => set('host', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-la">{t('accessKey')}</Label>
                    <Input id="crm-la" type="password" autoComplete="new-password" value={f.access_key ?? ''} onChange={(e) => set('access_key', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-ls">{t('secretKey')}</Label>
                    <Input id="crm-ls" type="password" autoComplete="new-password" value={f.secret_key ?? ''} onChange={(e) => set('secret_key', e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{t('storedNote')}</p>
              <Button onClick={connect} disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t('connect', { provider: label(provider) })}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
