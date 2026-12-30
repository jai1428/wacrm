'use client';

// Social insights: how the workspace's Instagram posts and reels and
// Facebook Page posts are doing, and how many commenters became chats.

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { BarChart3, ExternalLink, Loader2, RefreshCw } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InstagramGlyph, MessengerGlyph } from '@/components/inbox/channel-badge';
import { cn } from '@/lib/utils';

interface Post {
  id: string;
  permalink: string | null;
  caption: string | null;
  thumbUrl: string | null;
  type: string | null;
  postedAt: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  views: number | null;
  commenters: number;
  chats: number;
  /** Buying-intent comments and WhatsApp leads (Intent Capture, #60); missing on old cached data. */
  intentComments?: number;
  whatsappLeads?: number;
}

interface Channel {
  connected: boolean;
  name: string | null;
  posts: Post[];
  error: string | null;
}

interface Insights {
  instagram: Channel;
  facebook: Channel;
  fetchedAt: string;
}

type ChannelKey = 'instagram' | 'facebook';
type SortKey = 'newest' | 'likes' | 'comments' | 'reach' | 'chats' | 'whatsappLeads';

const sum = (posts: Post[], key: 'likes' | 'comments' | 'reach' | 'views' | 'shares') =>
  posts.reduce((n, p) => n + (p[key] ?? 0), 0);
const hasAny = (posts: Post[], key: 'reach' | 'views' | 'shares') => posts.some((p) => p[key] !== null);

export function SocialInsights() {
  const t = useTranslations('SocialInsights');
  const ti = useTranslations('Intent');
  const format = useFormatter();
  const [data, setData] = useState<Insights | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [picked, setPicked] = useState<ChannelKey | null>(null);
  const [sort, setSort] = useState<SortKey>('newest');

  const load = useCallback(async (refresh: boolean) => {
    const res = await fetch(`/api/insights/social${refresh ? '?refresh=1' : ''}`).catch(() => null);
    if (res?.ok) {
      setData((await res.json()) as Insights);
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load(false);
    })();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  }

  const available: ChannelKey[] = data
    ? (['instagram', 'facebook'] as const).filter((c) => data[c].connected)
    : [];
  const channel: ChannelKey | null = picked && available.includes(picked) ? picked : (available[0] ?? null);
  const current = channel && data ? data[channel] : null;

  const posts = useMemo(() => {
    const list = [...(current?.posts ?? [])];
    const by = (k: 'likes' | 'comments' | 'reach' | 'chats' | 'whatsappLeads') => (a: Post, b: Post) => (b[k] ?? -1) - (a[k] ?? -1);
    if (sort === 'likes') list.sort(by('likes'));
    if (sort === 'comments') list.sort(by('comments'));
    if (sort === 'reach') list.sort(by('reach'));
    if (sort === 'chats') list.sort(by('chats'));
    if (sort === 'whatsappLeads') list.sort(by('whatsappLeads'));
    return list;
  }, [current, sort]);

  const n = (v: number | null) => (v === null ? '—' : format.number(v, { notation: v >= 10000 ? 'compact' : 'standard' }));

  return (
    <div>
      <PageHeader
        icon={BarChart3}
        title={t('title')}
        description={t('description')}
        actions={
          data && available.length > 0 ? (
            <Button size="sm" variant="outline" disabled={refreshing} onClick={() => void refresh()}>
              {refreshing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
              {t('refresh')}
            </Button>
          ) : undefined
        }
      />

      {!data && failed ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t('error')}</p>
      ) : !data ? (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
        </div>
      ) : available.length === 0 ? (
        <Card className="mt-6">
          <CardContent className="py-6 text-sm text-muted-foreground">
            {t('notConnected')}{' '}
            <Link href="/settings?tab=instagram" className="underline underline-offset-2">
              {t('connectInstagram')}
            </Link>{' '}
            ·{' '}
            <Link href="/settings?tab=messenger" className="underline underline-offset-2">
              {t('connectFacebook')}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-md border border-border p-0.5" role="tablist" aria-label={t('channelLabel')}>
              {available.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="tab"
                  aria-selected={channel === c}
                  onClick={() => setPicked(c)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm',
                    channel === c ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {c === 'instagram' ? <InstagramGlyph className="h-3.5 w-3.5" /> : <MessengerGlyph className="h-3.5 w-3.5" />}
                  {c === 'instagram' ? 'Instagram' : 'Facebook'}
                  {data[c].name && <span className="opacity-70">· {c === 'instagram' ? `@${data[c].name}` : data[c].name}</span>}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              {t('sortLabel')}
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
              >
                <option value="newest">{t('sortNewest')}</option>
                <option value="likes">{channel === 'facebook' ? t('sortReactions') : t('sortLikes')}</option>
                <option value="comments">{t('sortComments')}</option>
                <option value="reach">{t('sortReach')}</option>
                <option value="chats">{t('sortChats')}</option>
                <option value="whatsappLeads">{ti('sortLeads')}</option>
              </select>
            </label>
          </div>

          {current?.error && (
            <p className="rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">{current.error}</p>
          )}

          {current && current.posts.length > 0 && (
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: t('statPosts'), value: current.posts.length },
                { label: channel === 'facebook' ? t('statReactions') : t('statLikes'), value: sum(current.posts, 'likes') },
                { label: t('statComments'), value: sum(current.posts, 'comments') },
                { label: t('statReach'), value: hasAny(current.posts, 'reach') ? sum(current.posts, 'reach') : null },
                { label: t('statChats'), value: current.posts.reduce((x, p) => x + p.chats, 0) },
                { label: ti('statLeads'), value: current.posts.reduce((x, p) => x + (p.whatsappLeads ?? 0), 0) },
              ].map((s) => (
                <div key={s.label} className="bg-card px-4 py-3">
                  <dt className="text-xs text-muted-foreground">{s.label}</dt>
                  <dd className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{n(s.value)}</dd>
                </div>
              ))}
            </dl>
          )}

          {current && current.posts.length === 0 && !current.error ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('noPosts')}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">{t('colPost')}</th>
                    <th className="px-3 py-2 text-right font-medium">{channel === 'facebook' ? t('colReactions') : t('colLikes')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('colComments')}</th>
                    {channel === 'facebook' ? (
                      <th className="px-3 py-2 text-right font-medium">{t('colShares')}</th>
                    ) : (
                      <th className="px-3 py-2 text-right font-medium">{t('colViews')}</th>
                    )}
                    <th className="px-3 py-2 text-right font-medium">{t('colReach')}</th>
                    <th className="px-3 py-2 text-right font-medium" title={t('colChatsHelp')}>
                      {t('colChats')}
                    </th>
                    <th className="px-3 py-2 text-right font-medium" title={ti('colIntentHelp')}>
                      {ti('colIntent')}
                    </th>
                    <th className="px-3 py-2 text-right font-medium" title={ti('colLeadsHelp')}>
                      {ti('colLeads')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {posts.map((p) => (
                    <tr key={p.id} className="align-top">
                      <td className="px-3 py-2.5">
                        <div className="flex items-start gap-3">
                          {p.thumbUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.thumbUrl} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-muted">
                              {channel === 'facebook' ? (
                                <MessengerGlyph className="h-4 w-4 text-muted-foreground" />
                              ) : (
                                <InstagramGlyph className="h-4 w-4 text-muted-foreground" />
                              )}
                            </div>
                          )}
                          <div className="min-w-0 max-w-[48ch]">
                            <p className="line-clamp-2 text-foreground">{p.caption || t('noCaption')}</p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                              {p.type && <span>{t.has(`type.${p.type}`) ? t(`type.${p.type}`) : p.type}</span>}
                              {p.postedAt && <span>{format.dateTime(new Date(p.postedAt), { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                              {p.permalink && (
                                <a href={p.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
                                  {t('open')} <ExternalLink className="h-3 w-3" aria-hidden />
                                </a>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(p.likes)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(p.comments)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(channel === 'facebook' ? p.shares : p.views)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(p.reach)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {p.commenters > 0 ? (
                          <span title={t('chatsOf', { chats: p.chats, people: p.commenters })}>
                            {p.chats}
                            <span className="text-muted-foreground"> / {p.commenters}</span>
                          </span>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
                      </td>
                      <td className={cn('px-3 py-2.5 text-right tabular-nums', !p.intentComments && 'text-muted-foreground')}>{p.intentComments ?? 0}</td>
                      <td className={cn('px-3 py-2.5 text-right tabular-nums', p.whatsappLeads ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}>
                        {p.whatsappLeads ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t('footnote', { time: format.dateTime(new Date(data.fetchedAt), { hour: 'numeric', minute: '2-digit' }) })}
          </p>
        </div>
      )}
    </div>
  );
}
