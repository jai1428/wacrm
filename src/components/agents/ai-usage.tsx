'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { BarChart3 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/dashboard/skeleton';
import { BarChart } from '@/components/tremor/bar-chart';
import { formatCompactNumber } from '@/lib/currency';
import { parseISO } from 'date-fns';
import { aiChannelLabel, aiFeatureLabel, toCredits } from './ai-labels';

interface Bucket {
  calls: number;
  tokens: number;
  walletTokens: number;
  failed: number;
  blocked: number;
}

interface UsageResponse {
  window_days: number;
  totals: Bucket & { promptTokens: number; completionTokens: number };
  byFeature: (Bucket & { feature: string })[];
  byPerson: (Bucket & { userId: string | null; name: string | null })[];
  byChannel: (Bucket & { channel: string })[];
  byModel: (Bucket & { provider: string; model: string })[];
  daily: { date: string; tokens: number; calls: number }[];
}

const WINDOWS = [7, 30, 90, 365] as const;

/**
 * AI usage for owners and admins (roadmap #80): every AI use by AI tool,
 * person (or automatic), channel and model, in AI credits.
 */
export function AiUsageCard() {
  const t = useTranslations('AiControls');
  const locale = useLocale();
  const { accountId, accountRole, profileLoading } = useAuth();
  const canView = accountRole ? canEditSettings(accountRole) : false;

  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<UsageResponse | null>(null);
  const [perCredit, setPerCredit] = useState(1000);
  const loadedRef = useRef<string | null>(null);

  const fetchUsage = useCallback(
    async (windowDays: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ days: String(windowDays), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        const [res, ctl] = await Promise.all([
          fetch(`/api/ai/usage?${params}`, { cache: 'no-store' }),
          fetch('/api/ai/controls', { cache: 'no-store' }),
        ]);
        const json = await res.json().catch(() => null);
        const c = await ctl.json().catch(() => null);
        if (typeof c?.tokensPerCredit === 'number' && c.tokensPerCredit > 0) setPerCredit(c.tokensPerCredit);
        if (!res.ok) {
          toast.error(json?.error ?? t('usage.loadFailed'));
          setData(null);
          return;
        }
        setData(json as UsageResponse);
      } catch {
        toast.error(t('usage.loadFailed'));
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!canView || !accountId) return;
    const key = `${accountId}:${days}`;
    if (loadedRef.current === key) return;
    loadedRef.current = key;
    void fetchUsage(days);
  }, [canView, accountId, days, fetchUsage]);

  if (profileLoading || !canView) return null;

  const credits = (tokens: number) => toCredits(tokens, perCredit);
  const creditsLabel = t('usage.credits');
  const chartData =
    data?.daily.map((d) => ({
      day: parseISO(d.date).toLocaleDateString(locale, { month: 'short', day: 'numeric' }),
      [creditsLabel]: Number(credits(d.tokens).toFixed(2)),
    })) ?? [];
  const hasUse = (data?.totals.calls ?? 0) > 0;

  const row = (b: Bucket) => t('usage.row', { credits: formatCompactNumber(credits(b.tokens)), count: b.calls });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-primary" /> {t('usage.title')}
            </CardTitle>
            <CardDescription>{t('usage.description')}</CardDescription>
          </div>
          <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <SelectTrigger className="w-36 flex-shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WINDOWS.map((w) => (
                <SelectItem key={w} value={String(w)}>
                  {t('usage.window', { days: w })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading || !data ? (
          <Skeleton className="h-[220px] w-full" />
        ) : !hasUse ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <BarChart3 className="h-8 w-8 opacity-40" />
            <p>{t('usage.empty', { days: data.window_days })}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Stat label={t('usage.credits')} value={formatCompactNumber(credits(data.totals.tokens))} />
              <Stat label={t('usage.uses')} value={formatCompactNumber(data.totals.calls)} />
              <Stat label={t('usage.charged')} value={formatCompactNumber(credits(data.totals.walletTokens))} />
              <Stat label={t('usage.failed')} value={formatCompactNumber(data.totals.failed)} />
              <Stat label={t('usage.blocked')} value={formatCompactNumber(data.totals.blocked)} />
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">{t('usage.perDay')}</p>
              <BarChart
                data={chartData}
                index="day"
                categories={[creditsLabel]}
                colors={['violet']}
                valueFormatter={(v) => formatCompactNumber(v)}
                showLegend={false}
                yAxisWidth={48}
                className="h-[200px]"
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Breakdown
                title={t('usage.byFeature')}
                items={data.byFeature.map((f) => ({ key: f.feature, label: aiFeatureLabel(t, f.feature), value: row(f) }))}
              />
              <Breakdown
                title={t('usage.byPerson')}
                items={data.byPerson.map((p) => ({ key: p.userId ?? 'auto', label: p.name ?? t('usage.automatic'), value: row(p) }))}
              />
              <Breakdown
                title={t('usage.byChannel')}
                items={data.byChannel.map((c) => ({ key: c.channel, label: aiChannelLabel(t, c.channel), value: row(c) }))}
              />
              <Breakdown
                title={t('usage.byModel')}
                items={data.byModel.map((m) => ({ key: `${m.provider}:${m.model}`, label: `${m.model} (${m.provider})`, value: row(m) }))}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t('usage.ownKeyNote', { tokens: perCredit })}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Breakdown({ title, items }: { title: string; items: { key: string; label: string; value: string }[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p>
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{i.label}</span>
            <span className="flex-shrink-0 tabular-nums text-muted-foreground">{i.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
