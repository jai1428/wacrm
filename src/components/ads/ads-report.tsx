'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ExternalLink, Image as ImageIcon, Megaphone } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { createClient } from '@/lib/supabase/client';
import { safeReferralUrl } from '@/lib/contacts/referral-source';
import { adName, adTotals, conversionRate, formatRupees, type AdReportRow } from '@/lib/ads/report';
import { cn } from '@/lib/utils';

const RANGES = [7, 30, 90] as const;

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

/** Click-to-WhatsApp ads: clicks, leads and sales per ad. */
export function AdsReport() {
  const tr = useTranslations('AdsReport');
  const format = useFormatter();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [state, setState] = useState<{ days: number; rows: AdReportRow[]; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));
    createClient()
      .rpc('ad_report', { p_since: since.toISOString() })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('[ads] report failed:', error);
        setState({ days, rows: (data ?? []) as AdReportRow[], error: Boolean(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  const rows = state?.days === days ? state.rows : null;
  const totals = rows ? adTotals(rows) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{tr('period', { days })}</p>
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
              {tr('days', { days: r })}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={tr('clicks')} value={totals ? String(totals.clicks) : '…'} hint={tr('clicksHint')} />
        <Stat label={tr('leads')} value={totals ? String(totals.leads) : '…'} hint={totals ? tr('newToYou', { count: totals.newContacts }) : undefined} />
        <Stat label={tr('converted')} value={totals ? String(totals.converted) : '…'} hint={totals ? tr('ofLeads', { rate: conversionRate(totals.converted, totals.leads) }) : undefined} />
        <Stat label={tr('wonValue')} value={totals ? formatRupees(totals.wonValue) : '…'} hint={tr('wonHint')} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{tr('yourAds')}</CardTitle>
          <CardDescription>{tr('yourAdsDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          {!rows ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{tr('loading')}</p>
          ) : state?.error ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{tr('loadFailed')}</p>
          ) : rows.length === 0 ? (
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
                    <TableHead>{tr('ad')}</TableHead>
                    <TableHead className="text-right">{tr('clicksCol')}</TableHead>
                    <TableHead className="text-right">{tr('leads')}</TableHead>
                    <TableHead className="text-right">{tr('converted')}</TableHead>
                    <TableHead className="text-right">{tr('wonCol')}</TableHead>
                    <TableHead className="text-right">{tr('lastChat')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const link = safeReferralUrl(r.source_url);
                    return (
                      <TableRow key={r.ad_key}>
                        <TableCell>
                          <div className="flex min-w-[220px] items-center gap-3">
                            <Thumb url={r.thumbnail_url} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">{adName(r)}</p>
                              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                {r.source_id ? tr('adId', { id: r.source_id }) : tr('noAdId')}
                                {link && (
                                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                                    · {tr('viewAd')} <ExternalLink className="size-3" aria-hidden />
                                  </a>
                                )}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.clicks}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.leads}
                          {Number(r.new_contacts) > 0 && <span className="block text-xs text-muted-foreground">{tr('newCount', { count: r.new_contacts })}</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.converted}
                          <span className="block text-xs text-muted-foreground">{conversionRate(Number(r.converted), Number(r.leads))}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {Number(r.won_value) > 0 ? formatRupees(Number(r.won_value)) : '—'}
                          {Number(r.won_deals) > 0 && (
                            <span className="block text-xs text-muted-foreground">
                              {tr('deals', { count: Number(r.won_deals) })}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {format.dateTime(new Date(r.last_click), { day: 'numeric', month: 'short' })}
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
