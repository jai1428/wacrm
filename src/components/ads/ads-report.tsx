'use client';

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
  const t = rows ? adTotals(rows) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Chats from ads in the last {days} days</p>
        <div className="flex gap-1" role="group" aria-label="Period">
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
              {r} days
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ad clicks" value={t ? String(t.clicks) : '…'} hint="Chats opened from an ad" />
        <Stat label="Leads" value={t ? String(t.leads) : '…'} hint={t ? `${t.newContacts} new to you` : undefined} />
        <Stat label="Converted" value={t ? String(t.converted) : '…'} hint={t ? `${conversionRate(t.converted, t.leads)} of leads` : undefined} />
        <Stat label="Won deal value" value={t ? formatRupees(t.wonValue) : '…'} hint="Deals won after the ad click" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Your ads</CardTitle>
          <CardDescription>
            Each click-to-WhatsApp ad that opened a chat. A lead counts as converted when it&apos;s marked Converted or a deal is
            won.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!rows ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : state?.error ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Couldn&apos;t load the ads report. Refresh to try again.</p>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Megaphone className="size-6 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium text-foreground">No ad chats in this period</p>
              <p className="max-w-md text-xs text-muted-foreground">
                Run a Facebook or Instagram ad with a &quot;Send WhatsApp message&quot; button to your connected number. Every chat it
                opens shows up here with its ad.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ad</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                    <TableHead className="text-right">Leads</TableHead>
                    <TableHead className="text-right">Converted</TableHead>
                    <TableHead className="text-right">Won value</TableHead>
                    <TableHead className="text-right">Last chat</TableHead>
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
                                {r.source_id ? `ID ${r.source_id}` : 'No ad ID'}
                                {link && (
                                  <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                                    · View ad <ExternalLink className="size-3" aria-hidden />
                                  </a>
                                )}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.clicks}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.leads}
                          {Number(r.new_contacts) > 0 && <span className="block text-xs text-muted-foreground">{r.new_contacts} new</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.converted}
                          <span className="block text-xs text-muted-foreground">{conversionRate(Number(r.converted), Number(r.leads))}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {Number(r.won_value) > 0 ? formatRupees(Number(r.won_value)) : '—'}
                          {Number(r.won_deals) > 0 && (
                            <span className="block text-xs text-muted-foreground">
                              {r.won_deals} deal{Number(r.won_deals) === 1 ? '' : 's'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {new Date(r.last_click).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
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
