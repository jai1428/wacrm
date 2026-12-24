'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Unplug, Users } from 'lucide-react';
import { toast } from 'sonner';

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

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** Connect one CRM and keep contacts and chats in it (roadmap #30). */
export function CrmSyncCard({ accountId }: { accountId: string }) {
  const [conn, setConn] = useState<Conn | null | undefined>(undefined);
  const [provider, setProvider] = useState<CrmProvider>('hubspot');
  const [f, setF] = useState<Record<string, string>>({ region: 'in', module: 'Leads', host: '' });
  const [busy, setBusy] = useState(false);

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
        toast.error(body.error ?? "Couldn't connect.");
        return;
      }
      setF({ region: 'in', module: 'Leads', host: '' });
      toast.success('Connected. New and changed contacts sync every 10 minutes.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function patch(body: Record<string, unknown>, done: string) {
    const res = await fetch('/api/connections/crm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) toast.error("Couldn't change it.");
    else toast.success(done);
    await load();
  }

  async function disconnect() {
    if (!window.confirm('Disconnect the CRM? Syncing stops and the keys are deleted from Metawox. Records already in your CRM stay.')) return;
    const res = await fetch('/api/connections/crm', { method: 'DELETE' });
    if (!res.ok) toast.error("Couldn't disconnect.");
    await load();
  }

  const label = (p: CrmProvider) => CRM_PROVIDERS.find((x) => x.id === p)?.label ?? p;
  const backfillQueued = !!conn && new Date(conn.contacts_cursor).getFullYear() < 2001;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="size-4 text-primary" aria-hidden />
          CRM sync
        </CardTitle>
        <CardDescription>
          Keep HubSpot, Zoho CRM or LeadSquared up to date: new and changed contacts are added by phone number, and WhatsApp chats are saved as notes on
          the record.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {conn === undefined ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : conn ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Connected to {label(conn.provider)}
                  {conn.provider === 'zoho' && ` (${String(conn.settings.module ?? 'Leads')})`}
                </p>
                <p className="text-xs text-muted-foreground">
                  Since {when(conn.connected_at)} · {conn.synced_count} contact{conn.synced_count === 1 ? '' : 's'} synced · {conn.notes_count} chat note
                  {conn.notes_count === 1 ? '' : 's'}
                  {conn.last_sync_at ? ` · last run ${when(conn.last_sync_at)}` : ' · first run within 10 minutes'}
                </p>
              </div>
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-red-600" onClick={disconnect}>
                <Unplug className="size-3.5" aria-hidden />
                Disconnect
              </Button>
            </div>
            {conn.last_error && <p className="rounded-md bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-400">Last run: {conn.last_error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                <span>
                  <span className="block text-sm font-medium text-foreground">Sync contacts</span>
                  <span className="block text-xs text-muted-foreground">Name, phone and email, matched by phone.</span>
                </span>
                <Switch checked={conn.sync_contacts} onCheckedChange={(v) => patch({ sync_contacts: v }, v ? 'Contact sync on.' : 'Contact sync off.')} aria-label="Sync contacts" />
              </label>
              <label className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
                <span>
                  <span className="block text-sm font-medium text-foreground">Save chats as notes</span>
                  <span className="block text-xs text-muted-foreground">One note per contact each run, with the new messages.</span>
                </span>
                <Switch checked={conn.log_messages} onCheckedChange={(v) => patch({ log_messages: v }, v ? 'Chat notes on.' : 'Chat notes off.')} aria-label="Save chats as notes" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={backfillQueued || !conn.sync_contacts} onClick={() => patch({ backfill: true }, 'Existing contacts will be sent, 40 every 10 minutes.')}>
                <RefreshCw className="size-3.5" aria-hidden />
                {backfillQueued ? 'Sending existing contacts…' : 'Send existing contacts too'}
              </Button>
              <span className="text-xs text-muted-foreground">Only contacts added or changed after connecting are sent unless you do this.</span>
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
                  <li>In HubSpot, open Settings → Integrations → Private apps (or Development → Legacy apps) and create an app named Metawox.</li>
                  <li>Under Scopes, tick crm.objects.contacts.read and crm.objects.contacts.write, then create it.</li>
                  <li>Copy its access key and paste it below.</li>
                </ol>
                <div className="space-y-1.5">
                  <Label htmlFor="crm-hs">Access key</Label>
                  <Input id="crm-hs" type="password" autoComplete="off" value={f.access ?? ''} placeholder="pat-na1-…" onChange={(e) => set('access', e.target.value)} />
                </div>
              </div>
            )}

            {provider === 'zoho' && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                  <li>Open the Zoho API console (api-console.zoho.in for India) and add a Self Client.</li>
                  <li>Copy its client ID and client secret.</li>
                  <li>
                    On Generate Code, enter the scope <code className="rounded bg-muted px-1 text-xs">ZohoCRM.modules.ALL</code>, choose 10 minutes, and create. Paste the
                    code below and connect within those 10 minutes.
                  </li>
                </ol>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zr">Data centre</Label>
                    <select id="crm-zr" className={selectCls} value={f.region} onChange={(e) => set('region', e.target.value)}>
                      {ZOHO_REGIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zm">Add WhatsApp contacts as</Label>
                    <select id="crm-zm" className={selectCls} value={f.module} onChange={(e) => set('module', e.target.value)}>
                      <option value="Leads">Leads</option>
                      <option value="Contacts">Contacts</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zi">Client ID</Label>
                    <Input id="crm-zi" autoComplete="off" value={f.client_id ?? ''} onChange={(e) => set('client_id', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-zs">Client secret</Label>
                    <Input id="crm-zs" type="password" autoComplete="off" value={f.client_key ?? ''} onChange={(e) => set('client_key', e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="crm-zc">Grant code</Label>
                    <Input id="crm-zc" type="password" autoComplete="off" value={f.code ?? ''} onChange={(e) => set('code', e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {provider === 'leadsquared' && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
                  <li>In LeadSquared, open My Profile → Settings → API and Webhooks.</li>
                  <li>Copy the API host, access key and secret key and paste them below.</li>
                </ol>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-lh">API host</Label>
                    <Input id="crm-lh" autoComplete="off" value={f.host ?? ''} placeholder="api-in21.leadsquared.com" onChange={(e) => set('host', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-la">Access key</Label>
                    <Input id="crm-la" type="password" autoComplete="off" value={f.access_key ?? ''} onChange={(e) => set('access_key', e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="crm-ls">Secret key</Label>
                    <Input id="crm-ls" type="password" autoComplete="off" value={f.secret_key ?? ''} onChange={(e) => set('secret_key', e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Checked with the CRM, then stored encrypted. Only Metawox&apos;s server uses them.</p>
              <Button onClick={connect} disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Connect {label(provider)}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
