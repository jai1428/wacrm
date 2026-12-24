'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, Plug, Plus, Webhook } from 'lucide-react';
import { toast } from 'sonner';

import { CrmSyncCard } from '@/components/integrations/crm-sync-card';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { asMapping } from '@/lib/integrations/inbound';
import { asShipping } from '@/lib/integrations/shipping';
import { asStore } from '@/lib/integrations/store';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface HookListRow {
  id: string;
  name: string;
  enabled: boolean;
  mapping: unknown;
  received_count: number;
  error_count: number;
  last_received_at: string | null;
  last_error: string | null;
}

const TOOLS = [
  { name: 'Pabbly Connect', how: 'Add an action "API by Pabbly" (or Webhook), method POST, paste your URL, and send the fields as JSON.' },
  { name: 'Zapier', how: 'Add the action "Webhooks by Zapier → POST", paste your URL, payload type JSON, and add your fields as data.' },
  { name: 'Make', how: 'Add the "HTTP → Make a request" module, method POST, paste your URL, body type JSON.' },
  { name: 'n8n', how: 'Add an "HTTP Request" node, method POST, paste your URL, send body as JSON.' },
  { name: 'Google Sheets', how: 'Use Pabbly, Zapier or Make with a "New row" trigger, then post the row to your URL.' },
  { name: 'Shopify and WooCommerce', how: 'Create a webhook, open it and pick Shopify or WooCommerce under Connect a source for order and abandoned-cart messages.' },
  { name: 'Website forms', how: 'Point your form plugin\u2019s webhook (Elementor, WPForms, Contact Form 7, Webflow) at your URL.' },
];

function statusOf(h: HookListRow): { label: string; className: string } {
  if (!h.enabled) return { label: 'Off', className: 'bg-muted text-muted-foreground' };
  const m = asMapping(h.mapping);
  if (!m.phone && !asShipping(m.shipping)?.status_path && !asStore(m.store)) return { label: 'Waiting for a sample', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' };
  if (h.last_error) return { label: 'Last request had a problem', className: 'bg-red-500/10 text-red-700 dark:text-red-400' };
  return { label: 'Active', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' };
}

export default function IntegrationsPage() {
  const router = useRouter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [hooks, setHooks] = useState<HookListRow[] | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!accountId || !isAdmin) return;
    createClient()
      .from('inbound_hooks')
      .select('id, name, enabled, mapping, received_count, error_count, last_received_at, last_error')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .then(({ data }) => setHooks((data ?? []) as HookListRow[]));
  }, [accountId, isAdmin]);

  async function create() {
    if (!accountId) return;
    setCreating(true);
    const { data, error } = await createClient()
      .from('inbound_hooks')
      .insert({ account_id: accountId, name: 'New webhook' })
      .select('id')
      .single();
    setCreating(false);
    if (error || !data) {
      toast.error("Couldn't create the webhook. Please try again.");
      return;
    }
    router.push(`/connections/${data.id}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader icon={Plug} title="Integrations" description="Bring leads in from your other tools, reply on WhatsApp automatically, and keep your CRM up to date." />
        {isAdmin && (
          <Button onClick={create} disabled={creating} className="shrink-0">
            {creating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            New webhook
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Webhook className="size-4 text-primary" aria-hidden />
            Incoming webhooks
          </CardTitle>
          <CardDescription>
            A private URL your tools send data to. Send one test, match the fields once, and every new lead is saved as a contact and can
            get a WhatsApp template straight away.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!isAdmin ? (
            <p className="text-sm text-muted-foreground">Only owners and admins can see and manage webhooks, because each URL is a secret.</p>
          ) : !hooks ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
          ) : hooks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="text-sm font-medium text-foreground">No webhooks yet</p>
              <p className="max-w-md text-xs text-muted-foreground">Create one for each source, for example &quot;Website form&quot; or &quot;Facebook leads via Pabbly&quot;.</p>
              <Button size="sm" className="mt-1" onClick={create} disabled={creating}>
                <Plus className="size-3.5" aria-hidden />
                Create a webhook
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Requests</TableHead>
                    <TableHead className="text-right">Last request</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {hooks.map((h) => {
                    const st = statusOf(h);
                    return (
                      <TableRow key={h.id} className="cursor-pointer" onClick={() => router.push(`/connections/${h.id}`)}>
                        <TableCell>
                          <Link href={`/connections/${h.id}`} className="font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                            {h.name}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <span className={cn('rounded-full px-2 py-0.5 text-xs', st.className)}>{st.label}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {h.received_count}
                          {h.error_count > 0 && <span className="block text-xs text-red-600">{h.error_count} with problems</span>}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {h.last_received_at ? new Date(h.last_received_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {isAdmin && accountId && <CrmSyncCard accountId={accountId} />}

      <div>
        <h2 className="text-sm font-medium text-foreground">Works with</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Anything that can send a web request. A few common setups:</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((t) => (
            <div key={t.name} className="rounded-lg border border-border bg-card p-4">
              <p className="text-sm font-medium text-foreground">{t.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t.how}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-sm text-muted-foreground">
          Building your own connection? The Metawox API can send messages, manage contacts and notify you about new messages.{' '}
          <Link href="/settings?tab=api" className="text-primary hover:underline">
            Create an API key
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
