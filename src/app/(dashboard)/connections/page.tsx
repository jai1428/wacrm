'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, Plug, Plus, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';

import { CrmSyncCard } from '@/components/integrations/crm-sync-card';
import { LeadAdsCard } from '@/components/integrations/lead-ads-card';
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

const TOOLS = ['pabbly', 'zapier', 'make', 'n8n', 'sheets', 'stores', 'forms'] as const;

function statusOf(h: HookListRow): { key: 'off' | 'waiting' | 'problem' | 'active'; className: string } {
  if (!h.enabled) return { key: 'off', className: 'bg-muted text-muted-foreground' };
  const m = asMapping(h.mapping);
  if (!m.phone && !asShipping(m.shipping)?.status_path && !asStore(m.store)) return { key: 'waiting', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' };
  if (h.last_error) return { key: 'problem', className: 'bg-red-500/10 text-red-700 dark:text-red-400' };
  return { key: 'active', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' };
}

export default function IntegrationsPage() {
  const router = useRouter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [hooks, setHooks] = useState<HookListRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const t = useTranslations('IntegrationsPage');
  const format = useFormatter();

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
      .insert({ account_id: accountId, name: t('newWebhookName') })
      .select('id')
      .single();
    setCreating(false);
    if (error || !data) {
      toast.error(t('createFailed'));
      return;
    }
    router.push(`/connections/${data.id}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PageHeader icon={Plug} title={t('title')} description={t('description')} />
        {isAdmin && (
          <Button onClick={create} disabled={creating} className="shrink-0">
            {creating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            {t('newWebhook')}
          </Button>
        )}
      </div>

      {isAdmin && accountId && <LeadAdsCard accountId={accountId} />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Webhook className="size-4 text-primary" aria-hidden />
            {t('incoming')}
          </CardTitle>
          <CardDescription>{t('incomingDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          {!isAdmin ? (
            <p className="text-sm text-muted-foreground">{t('adminsOnly')}</p>
          ) : !hooks ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('loading')}</p>
          ) : hooks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="text-sm font-medium text-foreground">{t('empty')}</p>
              <p className="max-w-md text-xs text-muted-foreground">{t('emptyHint')}</p>
              <Button size="sm" className="mt-1" onClick={create} disabled={creating}>
                <Plus className="size-3.5" aria-hidden />
                {t('create')}
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('name')}</TableHead>
                    <TableHead>{t('statusCol')}</TableHead>
                    <TableHead className="text-right">{t('requests')}</TableHead>
                    <TableHead className="text-right">{t('lastRequest')}</TableHead>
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
                          <span className={cn('rounded-full px-2 py-0.5 text-xs', st.className)}>{t(`status.${st.key}`)}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {h.received_count}
                          {h.error_count > 0 && <span className="block text-xs text-red-600">{t('withProblems', { count: h.error_count })}</span>}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {h.last_received_at ? format.dateTime(new Date(h.last_received_at), { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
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
        <h2 className="text-sm font-medium text-foreground">{t('worksWith')}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('worksWithHint')}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((k) => (
            <div key={k} className="rounded-lg border border-border bg-card p-4">
              <p className="text-sm font-medium text-foreground">{t(`tools.${k}.name`)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t(`tools.${k}.how`)}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-sm text-muted-foreground">
          {t.rich('api', {
            link: (c) => (
              <Link href="/settings?tab=api" className="text-primary hover:underline">
                {c}
              </Link>
            ),
          })}
        </p>
      </div>
    </div>
  );
}
