'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Overview {
  conversations: number;
  resolved: number;
  analysed: number;
  sentiment: { positive: number; neutral: number; negative: number };
  intents: { intent: string; count: number }[];
  by_day: { day: string; positive: number; neutral: number; negative: number; resolved: number }[];
}

interface RecentInsight {
  id: string;
  conversation_id: string;
  closed_at: string;
  intent: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  summary: string | null;
  contacts: { name: string | null; phone: string } | null;
}

const SENTIMENT_STYLE = {
  positive: { label: 'Positive', bar: 'bg-emerald-500', chip: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  neutral: { label: 'Neutral', bar: 'bg-neutral-400', chip: 'bg-muted text-muted-foreground' },
  negative: { label: 'Negative', bar: 'bg-red-500', chip: 'bg-red-500/10 text-red-700 dark:text-red-400' },
} as const;

const RANGES = [7, 30, 90] as const;

function pct(n: number, d: number): string {
  return d > 0 ? `${Math.round((n / d) * 100)}%` : '—';
}

/** AI Insights: resolution rate, how customers felt, what they asked about. */
export function InsightsPanel() {
  const { accountId } = useAuth();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [data, setData] = useState<{ days: number; overview: Overview } | null>(null);
  const [recent, setRecent] = useState<RecentInsight[] | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (!accountId) return;
    const db = createClient();
    db.from('ai_features')
      .select('insights_enabled')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data: f }) => setEnabled(Boolean((f as { insights_enabled?: boolean } | null)?.insights_enabled)));
    db.from('conversation_insights')
      .select('id, conversation_id, closed_at, intent, sentiment, summary, contacts(name, phone)')
      .eq('account_id', accountId)
      .order('closed_at', { ascending: false })
      .limit(15)
      .then(({ data: rows }) => setRecent((rows ?? []) as unknown as RecentInsight[]));
  }, [accountId]);

  useEffect(() => {
    let cancelled = false;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));
    createClient()
      .rpc('insights_overview', { p_since: since.toISOString(), p_tz: 'Asia/Kolkata' })
      .then(({ data: o }) => {
        if (!cancelled && o) setData({ days, overview: o as Overview });
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  const o = data?.days === days ? data.overview : null;
  const totalSentiment = o ? o.sentiment.positive + o.sentiment.neutral + o.sentiment.negative : 0;
  const maxIntent = o?.intents[0]?.count ?? 0;

  return (
    <div className="space-y-4">
      {enabled === false && (
        <p className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          AI Insights is off. An owner or admin can turn it on in the Setup tab under &quot;More AI help&quot;. Resolution numbers below work
          either way.
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Chats in the last {days} days</p>
        <div role="group" aria-label="Period" className="inline-flex rounded-lg border border-border p-0.5">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={days === r}
              onClick={() => setDays(r)}
              className={cn('rounded-md px-3 py-1 text-sm', days === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>

      {!o ? (
        <Loader2 className="size-5 animate-spin text-primary" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Resolution rate</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{pct(o.resolved, o.conversations)}</p>
                <p className="text-xs text-muted-foreground">
                  {o.resolved} of {o.conversations} chats closed
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Happy customers</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{pct(o.sentiment.positive, totalSentiment)}</p>
                <p className="text-xs text-muted-foreground">of {o.analysed} analysed chats ended positive</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="py-4">
                <p className="text-xs text-muted-foreground">Unhappy customers</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{pct(o.sentiment.negative, totalSentiment)}</p>
                <p className="text-xs text-muted-foreground">{o.sentiment.negative} chats ended negative</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>How customers felt, by day</CardTitle>
                <CardDescription>Closed chats analysed each day, split by sentiment.</CardDescription>
              </CardHeader>
              <CardContent>
                {o.by_day.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No analysed chats yet.</p>
                ) : (
                  <SentimentByDay rows={o.by_day} />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>What customers asked about</CardTitle>
                <CardDescription>Main reason for each analysed chat.</CardDescription>
              </CardHeader>
              <CardContent>
                {o.intents.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No analysed chats yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {o.intents.map((i) => (
                      <li key={i.intent}>
                        <div className="mb-1 flex items-baseline justify-between text-sm">
                          <span className="text-foreground">{i.intent}</span>
                          <span className="tabular-nums text-muted-foreground">{i.count}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${(i.count / maxIntent) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recently closed chats</CardTitle>
          <CardDescription>Written by AI when each chat was closed.</CardDescription>
        </CardHeader>
        <CardContent>
          {recent === null ? (
            <Loader2 className="size-4 animate-spin text-primary" />
          ) : recent.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Nothing yet. Insights appear a few minutes after a chat is closed.</p>
          ) : (
            <ul className="divide-y divide-border">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                  <Link href={`/inbox?c=${r.conversation_id}`} className="w-40 shrink-0 truncate text-sm font-medium text-foreground hover:underline">
                    {r.contacts?.name || r.contacts?.phone || 'Customer'}
                  </Link>
                  <span className={cn('w-fit shrink-0 rounded-full px-2 py-0.5 text-xs', SENTIMENT_STYLE[r.sentiment].chip)}>
                    {SENTIMENT_STYLE[r.sentiment].label}
                  </span>
                  <span className="w-fit shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">{r.intent}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">{r.summary}</span>
                  <time dateTime={r.closed_at} className="shrink-0 text-xs text-muted-foreground">
                    {new Date(r.closed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SentimentByDay({ rows }: { rows: Overview['by_day'] }) {
  const max = Math.max(...rows.map((r) => r.positive + r.neutral + r.negative), 1);
  return (
    <div>
      <div className="flex h-36 items-end gap-1" role="img" aria-label="Analysed chats per day by sentiment">
        {rows.map((r) => {
          const total = r.positive + r.neutral + r.negative;
          return (
            <div key={r.day} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${r.day}: ${r.positive} positive, ${r.neutral} neutral, ${r.negative} negative`}>
              <div className="flex flex-col overflow-hidden rounded-sm" style={{ height: `${(total / max) * 100}%` }}>
                <div className={SENTIMENT_STYLE.negative.bar} style={{ flex: r.negative }} />
                <div className={SENTIMENT_STYLE.neutral.bar} style={{ flex: r.neutral }} />
                <div className={SENTIMENT_STYLE.positive.bar} style={{ flex: r.positive }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
        <span>{rows[0].day.slice(5)}</span>
        <span className="flex gap-3">
          {(['positive', 'neutral', 'negative'] as const).map((s) => (
            <span key={s} className="inline-flex items-center gap-1">
              <span className={cn('size-2 rounded-full', SENTIMENT_STYLE[s].bar)} />
              {SENTIMENT_STYLE[s].label}
            </span>
          ))}
        </span>
        <span>{rows[rows.length - 1].day.slice(5)}</span>
      </div>
    </div>
  );
}
