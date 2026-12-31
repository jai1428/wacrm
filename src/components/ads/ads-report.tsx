'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ExternalLink, Image as ImageIcon, Megaphone } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { createClient } from '@/lib/supabase/client';
import { safeReferralUrl } from '@/lib/contacts/referral-source';
import { adTotals, conversionRate, formatRupees, type AdReportRow } from '@/lib/ads/report';
import {
  buildRoiRows,
  costPer,
  formatMoney,
  formatRoas,
  groupRoi,
  roas,
  roiTotals,
  type RoiLevel,
  type SpendRow,
} from '@/lib/ads/spend';
import { cn } from '@/lib/utils';

/** Days back; 0 means all time (everything Meta and Metawox have). */
const RANGES = [7, 30, 90, 365, 0] as const;
const LEVELS: RoiLevel[] = ['ad', 'adset', 'campaign'];

type SpendDbRow = SpendRow & { currency: string | null };

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Thumb({ url }: { url: string | null }) {
  const safe = safeReferralUrl(url);
  if (!safe) {
    return (
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <ImageIcon className="size-4" aria-hidden />
      </span>
    );
  }
  // Meta's ad image; plain <img> since the host varies.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={safe} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-md object-cover" />;
}

/** Click-to-WhatsApp ads: clicks, leads and sales per ad, and what each ad cost (#61). */
export function AdsReport({ refreshKey = 0 }: { refreshKey?: number }) {
  const tr = useTranslations('AdsReport');
  const ts = useTranslations('AdSpend');
  const format = useFormatter();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [level, setLevel] = useState<RoiLevel>('ad');
  const [state, setState] = useState<{ key: string; rows: AdReportRow[]; spend: SpendDbRow[]; error: boolean } | null>(null);
  const stateKey = `${days}:${refreshKey}`;

  useEffect(() => {
    let cancelled = false;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    if (days === 0) since.setFullYear(2020, 0, 1);
    else since.setDate(since.getDate() - (days - 1));
    const sinceDay = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
    const db = createClient();
    Promise.all([
      db.rpc('ad_report', { p_since: since.toISOString() }),
      db
        .from('ad_spend_daily')
        .select('day, ad_id, ad_name, adset_id, adset_name, campaign_id, campaign_name, spend, impressions, clicks, meta_leads, meta_conversations, currency')
        .gte('day', sinceDay)
        .limit(50000),
    ]).then(([report, spend]) => {
      if (cancelled) return;
      if (report.error) console.error('[ads] report failed:', report.error);
      setState({
        key: stateKey,
        rows: (report.data ?? []) as AdReportRow[],
        spend: ((spend.data ?? []) as SpendDbRow[]).map((r) => ({
          ...r,
          spend: Number(r.spend),
          impressions: Number(r.impressions),
          clicks: Number(r.clicks),
          meta_leads: Number(r.meta_leads ?? 0),
          meta_conversations: Number(r.meta_conversations ?? 0),
        })),
        error: Boolean(report.error),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [days, stateKey]);

  const rows = state?.key === stateKey ? state.rows : null;
  const spendRows = state?.key === stateKey ? state.spend : [];
  const hasSpend = spendRows.length > 0;
  const currency = spendRows.find((r) => r.currency)?.currency ?? 'INR';
  const roiRows = rows ? groupRoi(buildRoiRows(rows, spendRows), hasSpend ? level : 'ad', ts('untracked')) : null;
  const totals = rows ? adTotals(rows) : null;
  const money = roiRows ? roiTotals(roiRows) : null;
  const hasMetaResults = !!money && (money.metaLeads > 0 || money.metaConversations > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{days === 0 ? ts('periodAll') : tr('period', { days })}</p>
        <div className="flex gap-1" role="group" aria-label={tr('periodLabel')}>
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={cn(
                'rounded-md border px-2.5 py-1 text-xs transition-colors',
                days === r ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              {r === 0 ? ts('allTime') : tr('days', { days: r })}
            </button>
          ))}
        </div>
      </div>

      {hasSpend && money && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={ts('spend')} value={formatMoney(money.spend, currency)} hint={ts('spendHint')} />
          <Stat label={ts('costPerLead')} value={formatMoney(costPer(money.spend, money.leads), currency)} hint={ts('costPerLeadHint')} />
          <Stat label={ts('costPerSale')} value={formatMoney(costPer(money.spend, money.converted), currency)} hint={ts('costPerSaleHint')} />
          <Stat label={ts('roas')} value={formatRoas(roas(money.wonValue, money.spend))} hint={ts('roasHint')} />
        </div>
      )}
      {hasSpend && hasMetaResults && money && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={ts('metaLeads')} value={String(money.metaLeads)} hint={ts('metaLeadsHint')} />
          <Stat label={ts('costPerMetaLead')} value={formatMoney(costPer(money.spend, money.metaLeads), currency)} hint={ts('costPerMetaLeadHint')} />
          <Stat label={ts('metaConversations')} value={String(money.metaConversations)} hint={ts('metaConversationsHint')} />
          <Stat label={ts('costPerConversation')} value={formatMoney(costPer(money.spend, money.metaConversations), currency)} hint={ts('costPerConversationHint')} />
        </div>
      )}
      {hasSpend && currency !== 'INR' && <p className="text-xs text-muted-foreground">{ts('currencyNote', { currency })}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={tr('clicks')} value={totals ? String(totals.clicks) : '…'} hint={tr('clicksHint')} />
        <Stat label={tr('leads')} value={totals ? String(totals.leads) : '…'} hint={totals ? tr('newToYou', { count: totals.newContacts }) : undefined} />
        <Stat label={tr('converted')} value={totals ? String(totals.converted) : '…'} hint={totals ? tr('ofLeads', { rate: conversionRate(totals.converted, totals.leads) }) : undefined} />
        <Stat label={tr('wonValue')} value={totals ? formatRupees(totals.wonValue) : '…'} hint={tr('wonHint')} />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5">
            <CardTitle className="text-base">{tr('yourAds')}</CardTitle>
            <CardDescription>{tr('yourAdsDesc')}</CardDescription>
          </div>
          {hasSpend && (
            <div className="flex gap-1" role="group" aria-label={ts('levelLabel')}>
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLevel(l)}
                  aria-pressed={level === l}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs transition-colors',
                    level === l ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  {ts(`level.${l}`)}
                </button>
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {!rows || !roiRows ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{tr('loading')}</p>
          ) : state?.error ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{tr('loadFailed')}</p>
          ) : roiRows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Megaphone className="size-6 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium text-foreground">{tr('empty')}</p>
              <p className="max-w-md text-xs text-muted-foreground">{tr('emptyHint')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{hasSpend ? ts(`level.${level}`) : tr('ad')}</TableHead>
                    {hasSpend && <TableHead className="text-right">{ts('spendCol')}</TableHead>}
                    {hasMetaResults && <TableHead className="text-right" title={ts('metaLeadsHint')}>{ts('metaLeadsCol')}</TableHead>}
                    <TableHead className="text-right">{tr('clicksCol')}</TableHead>
                    <TableHead className="text-right">{tr('leads')}</TableHead>
                    <TableHead className="text-right">{tr('converted')}</TableHead>
                    <TableHead className="text-right">{tr('wonCol')}</TableHead>
                    {hasSpend && <TableHead className="text-right">{ts('costPerLeadCol')}</TableHead>}
                    {hasSpend && <TableHead className="text-right">{ts('roasCol')}</TableHead>}
                    <TableHead className="text-right">{tr('lastChat')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roiRows.map((r) => {
                    const link = safeReferralUrl(r.ad?.source_url ?? null);
                    const sub =
                      level === 'ad' || !hasSpend
                        ? [r.adId ? tr('adId', { id: r.adId }) : tr('noAdId'), hasSpend ? (r.campaignName ?? null) : null].filter(Boolean).join(' · ')
                        : level === 'adset'
                          ? (r.campaignName ?? '')
                          : '';
                    return (
                      <TableRow key={r.key}>
                        <TableCell>
                          <div className="flex min-w-[220px] items-center gap-3">
                            {(level === 'ad' || !hasSpend) && <Thumb url={r.ad?.thumbnail_url ?? null} />}
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">{r.name}</p>
                              {(sub || link) && (
                                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                  <span className="truncate">{sub}</span>
                                  {link && (
                                    <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 hover:text-foreground">
                                      · {tr('viewAd')} <ExternalLink className="size-3" aria-hidden />
                                    </a>
                                  )}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        {hasSpend && <TableCell className="text-right tabular-nums">{r.spend > 0 ? formatMoney(r.spend, currency) : '—'}</TableCell>}
                        {hasMetaResults && (
                          <TableCell className="text-right tabular-nums">
                            {r.metaLeads}
                            {r.metaLeads > 0 && <span className="block text-xs text-muted-foreground">{formatMoney(costPer(r.spend, r.metaLeads), currency)}</span>}
                          </TableCell>
                        )}
                        <TableCell className="text-right tabular-nums">{r.chats}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.leads}
                          {r.newContacts > 0 && <span className="block text-xs text-muted-foreground">{tr('newCount', { count: r.newContacts })}</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.converted}
                          <span className="block text-xs text-muted-foreground">{conversionRate(r.converted, r.leads)}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.wonValue > 0 ? formatRupees(r.wonValue) : '—'}
                          {r.wonDeals > 0 && <span className="block text-xs text-muted-foreground">{tr('deals', { count: r.wonDeals })}</span>}
                        </TableCell>
                        {hasSpend && <TableCell className="text-right tabular-nums">{formatMoney(costPer(r.spend, r.leads), currency)}</TableCell>}
                        {hasSpend && (
                          <TableCell className={cn('text-right font-medium tabular-nums', (roas(r.wonValue, r.spend) ?? 0) >= 1 ? 'text-emerald-700 dark:text-emerald-400' : r.spend > 0 ? 'text-foreground' : 'text-muted-foreground')}>
                            {formatRoas(roas(r.wonValue, r.spend))}
                          </TableCell>
                        )}
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {r.lastChat ? format.dateTime(new Date(r.lastChat), { day: 'numeric', month: 'short' }) : '—'}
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
    </div>
  );
}
