'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download, Loader2, ScrollText } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { AI_FEATURES } from '@/lib/ai/controls';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/dashboard/skeleton';
import { formatCompactNumber } from '@/lib/currency';
import { aiChannelLabel, aiFeatureLabel, toCredits } from './ai-labels';

interface LogRow {
  id: string;
  created_at: string;
  mode: string;
  status: 'ok' | 'failed' | 'blocked';
  error: string | null;
  person: string | null;
  channel: string | null;
  conversation_id: string | null;
  model: string | null;
  total_tokens: number;
  wallet_tokens: number;
  details: Record<string, unknown> | null;
}

const RANGES = [1, 7, 30, 90, 365] as const;

/**
 * The AI log for owners and admins (roadmap #80): one line per AI use,
 * kept for the life of the workspace, with filters and a CSV download.
 */
export function AiUsageLog() {
  const t = useTranslations('AiControls');
  const format = useFormatter();
  const { accountId, accountRole, profileLoading } = useAuth();
  const canView = accountRole ? canEditSettings(accountRole) : false;

  const [range, setRange] = useState<number>(7);
  const [feature, setFeature] = useState('all');
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<LogRow[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [perCredit, setPerCredit] = useState(1000);

  const params = useMemo(() => {
    const p = new URLSearchParams({ from: new Date(Date.now() - range * 86_400_000).toISOString() });
    if (feature !== 'all') p.set('feature', feature);
    if (status !== 'all') p.set('status', status);
    return p;
  }, [range, feature, status]);

  const load = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      try {
        const p = new URLSearchParams(params);
        p.set('page', String(nextPage));
        const res = await fetch(`/api/ai/usage/log?${p}`, { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          toast.error(json?.error ?? t('log.loadFailed'));
          return;
        }
        setRows((prev) => (nextPage === 0 ? json.rows : [...prev, ...json.rows]));
        setHasMore(Boolean(json.hasMore));
        setPage(nextPage);
      } catch {
        toast.error(t('log.loadFailed'));
      } finally {
        setLoading(false);
      }
    },
    [params, t],
  );

  useEffect(() => {
    if (!canView || !accountId) return;
    void load(0);
  }, [canView, accountId, load]);

  useEffect(() => {
    if (!canView) return;
    fetch('/api/ai/controls', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (typeof j?.tokensPerCredit === 'number' && j.tokensPerCredit > 0) setPerCredit(j.tokensPerCredit);
      })
      .catch(() => {});
  }, [canView]);

  if (profileLoading || !canView) return null;

  const csvHref = `/api/ai/usage/log?${new URLSearchParams({ ...Object.fromEntries(params), format: 'csv' })}`;
  const statusClass = (s: LogRow['status']) =>
    s === 'ok' ? 'text-muted-foreground' : s === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400';

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScrollText className="h-4 w-4 text-primary" /> {t('log.title')}
            </CardTitle>
            <CardDescription>{t('log.description')}</CardDescription>
          </div>
          <a href={csvHref} download className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            <Download className="mr-2 h-4 w-4" /> {t('log.download')}
          </a>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <Select value={String(range)} onValueChange={(v) => setRange(Number(v))}>
            <SelectTrigger className="w-36" aria-label={t('log.range')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {d === 1 ? t('log.today') : t('usage.window', { days: d })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={feature} onValueChange={(v) => setFeature(v ?? "all")}>
            <SelectTrigger className="w-44" aria-label={t('log.colTool')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('log.allTools')}</SelectItem>
              {AI_FEATURES.map((f) => (
                <SelectItem key={f} value={f}>
                  {aiFeatureLabel(t, f)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => setStatus(v ?? "all")}>
            <SelectTrigger className="w-36" aria-label={t('log.colResult')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('log.allResults')}</SelectItem>
              <SelectItem value="ok">{t('status.ok')}</SelectItem>
              <SelectItem value="failed">{t('status.failed')}</SelectItem>
              <SelectItem value="blocked">{t('status.blocked')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {loading && rows.length === 0 ? (
          <Skeleton className="h-[200px] w-full" />
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t('log.empty')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('log.colTime')}</th>
                  <th className="px-3 py-2 font-medium">{t('log.colTool')}</th>
                  <th className="px-3 py-2 font-medium">{t('log.colWho')}</th>
                  <th className="px-3 py-2 font-medium">{t('log.colChannel')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('log.colCredits')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('log.colCharged')}</th>
                  <th className="px-3 py-2 font-medium">{t('log.colResult')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">
                      {format.dateTime(new Date(r.created_at), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </td>
                    <td className="px-3 py-2">
                      <span className="text-foreground">{aiFeatureLabel(t, r.mode)}</span>
                      {r.model && <span className="block text-xs text-muted-foreground">{r.model}</span>}
                    </td>
                    <td className="px-3 py-2">{r.person ?? t('usage.automatic')}</td>
                    <td className="px-3 py-2">
                      {r.channel ? aiChannelLabel(t, r.channel) : '—'}
                      {r.conversation_id && (
                        <Link href={`/inbox?c=${r.conversation_id}`} className="block text-xs text-primary hover:underline">
                          {t('log.openChat')}
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatCompactNumber(Math.round(toCredits(r.total_tokens, perCredit) * 100) / 100)}
                      {r.details?.estimated === true && <span className="block text-xs text-muted-foreground">{t('log.estimated')}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.wallet_tokens ? formatCompactNumber(Math.round(toCredits(r.wallet_tokens, perCredit) * 100) / 100) : '—'}
                    </td>
                    <td className={`px-3 py-2 ${statusClass(r.status)}`}>
                      {t(`status.${r.status}`)}
                      {r.error && <span className="block max-w-[16rem] truncate text-xs" title={r.error}>{r.status === 'blocked' ? t(`blocked.${r.error}`) : r.error}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMore && (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" size="sm" onClick={() => load(page + 1)} disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('log.loadMore')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
