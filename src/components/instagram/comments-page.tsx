'use client';

// Comments on the workspace's Instagram posts and reels (roadmap #35,
// phase 3) and Facebook Page posts (#53, part 3): public replies, the one
// private reply (Instagram DM or Messenger message) each allows per
// comment, hiding, and auto-reply rules.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Bot, Check, ExternalLink, EyeOff, Link2, Loader2, MessageCircle, MessageSquareReply, RotateCcw, Send, Sparkles } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { InstagramGlyph, MessengerGlyph } from '@/components/inbox/channel-badge';
import { cn } from '@/lib/utils';
import { COMMENT_INTENTS, WA_LINK_PLACEHOLDER, WA_LINK_ROOM, type CommentIntent } from '@/lib/intent/intent';
import { CommentRules } from './comment-rules';

export interface IgComment {
  id: string;
  channel: 'instagram' | 'facebook';
  isReply: boolean;
  mediaPermalink: string | null;
  mediaCaption: string | null;
  mediaThumb: string | null;
  mediaType: string | null;
  username: string | null;
  text: string;
  /** What the AI says the person wants (Intent Capture, #60). */
  intent?: CommentIntent | null;
  whatsappLinkSent?: boolean;
  onWhatsApp?: boolean;
  conversationId: string | null;
  publicReply: string | null;
  publicRepliedAt: string | null;
  privateReply: string | null;
  privateRepliedAt: string | null;
  canPrivateReply: boolean;
  hidden: boolean;
  done: boolean;
  lastError: string | null;
  ruleName: string | null;
  createdAt: string;
}

interface ListResponse {
  connected: boolean;
  instagram?: boolean;
  facebook?: boolean;
  username: string | null;
  open: number;
  /** Every comment, open or done. */
  total?: number;
  comments: IgComment[];
  intentEnabled?: boolean;
  nextBefore: string | null;
}

type IntentFilter = 'all' | 'buying' | CommentIntent;

const INTENT_STYLE: Record<CommentIntent, string> = {
  buy: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  price: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  info: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  support: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  complaint: 'bg-red-500/10 text-red-700 dark:text-red-400',
  praise: 'bg-pink-500/10 text-pink-700 dark:text-pink-400',
  spam: 'bg-muted text-muted-foreground',
  other: 'bg-muted text-muted-foreground',
};

const IG_DM_MAX_BYTES = 1000;
const FB_DM_MAX_CHARS = 2000;

/** Facebook post icon: the Messenger glyph is the Page's brand mark here. */
function ChannelMark({ channel, className }: { channel: 'instagram' | 'facebook'; className?: string }) {
  return channel === 'facebook' ? (
    <MessengerGlyph className={cn('text-[#0866ff]', className)} />
  ) : (
    <InstagramGlyph className={cn('text-pink-500', className)} />
  );
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** Size once {whatsapp_link} is filled in. */
const withLink = (s: string, measure: (x: string) => number) => {
  const links = s.split(WA_LINK_PLACEHOLDER).length - 1;
  return measure(s.split(WA_LINK_PLACEHOLDER).join('')) + links * WA_LINK_ROOM;
};

function CommentCard({ comment, onChanged }: { comment: IgComment; onChanged: (c: IgComment) => void }) {
  const t = useTranslations('IgComments');
  const ti = useTranslations('Intent');
  const format = useFormatter();
  const [mode, setMode] = useState<'reply' | 'private' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function act(action: string, body?: string) {
    setBusy(action);
    const res = await fetch(`/api/instagram/comments/${comment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, text: body }),
    }).catch(() => null);
    setBusy(null);
    const data = (await res?.json().catch(() => ({}))) as { message?: string; conversationId?: string | null };
    if (!res?.ok) {
      toast.error(data?.message ?? t('error'));
      return;
    }
    const now = new Date().toISOString();
    const next: IgComment = { ...comment, lastError: null };
    const linked = !!body && body.includes(WA_LINK_PLACEHOLDER);
    if (linked) next.whatsappLinkSent = true;
    if (action === 'reply') Object.assign(next, { publicReply: body ?? '', publicRepliedAt: now, done: true });
    if (action === 'private')
      Object.assign(next, {
        privateReply: body ?? '',
        privateRepliedAt: now,
        canPrivateReply: false,
        done: true,
        conversationId: data.conversationId ?? comment.conversationId,
      });
    if (action === 'hide' || action === 'unhide') next.hidden = action === 'hide';
    if (action === 'done' || action === 'reopen') next.done = action === 'done';
    onChanged(next);
    setMode(null);
    setText('');
    if (action === 'reply') toast.success(t('repliedToast'));
    if (action === 'private') toast.success(comment.channel === 'facebook' ? t('messengerToast') : t('dmToast'));
  }

  const isFb = comment.channel === 'facebook';
  const dmTooLong =
    mode === 'private' &&
    (isFb ? withLink(text.trim(), (x) => x.length) > FB_DM_MAX_CHARS : withLink(text.trim(), bytes) > IG_DM_MAX_BYTES);
  const addLink = () => setText((v) => (v.includes(WA_LINK_PLACEHOLDER) ? v : `${v.trimEnd()}${v.trim() ? ' ' : ''}${WA_LINK_PLACEHOLDER}`));

  return (
    <Card className={cn(comment.done && 'opacity-80')}>
      <CardContent className="space-y-3 py-4">
        <div className="flex items-start gap-3">
          {comment.mediaThumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={comment.mediaThumb} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-muted">
              <ChannelMark channel={comment.channel} className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <ChannelMark channel={comment.channel} className="h-3.5 w-3.5 self-center" />
              <span className="font-medium text-foreground">
                {comment.username ? (isFb ? comment.username : `@${comment.username}`) : t('someone')}
              </span>
              <span className="text-xs text-muted-foreground">{format.relativeTime(new Date(comment.createdAt))}</span>
              {comment.isReply && <span className="text-xs text-muted-foreground">{t('replyInThread')}</span>}
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{comment.text || t('noText')}</p>
            {(comment.mediaCaption || comment.mediaPermalink) && (
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {t('onPost')}{' '}
                {comment.mediaPermalink ? (
                  <a href={comment.mediaPermalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
                    {comment.mediaCaption ? comment.mediaCaption.slice(0, 60) : t('viewPost')}
                    <ExternalLink className="h-3 w-3" aria-hidden />
                  </a>
                ) : (
                  comment.mediaCaption?.slice(0, 60)
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {comment.intent && (
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5', INTENT_STYLE[comment.intent])}>
              <Sparkles className="h-3 w-3" aria-hidden /> {ti(`intents.${comment.intent}`)}
            </span>
          )}
          {comment.onWhatsApp ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/15 px-2 py-0.5 text-emerald-800 dark:text-emerald-300">
              <Check className="h-3 w-3" aria-hidden /> {ti('onWhatsApp')}
            </span>
          ) : (
            comment.whatsappLinkSent && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                <Link2 className="h-3 w-3" aria-hidden /> {ti('linkSent')}
              </span>
            )
          )}
          {comment.ruleName && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-primary">
              <Bot className="h-3 w-3" aria-hidden /> {t('autoReplied', { rule: comment.ruleName })}
            </span>
          )}
          {comment.hidden && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{t('hiddenChip')}</span>}
          {comment.done && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-400">{t('doneChip')}</span>}
        </div>

        {comment.publicReply && (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-foreground">
            <span className="font-medium">{t('yourPublicReply')}</span> {comment.publicReply}
          </p>
        )}
        {comment.privateReply && (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-foreground">
            <span className="font-medium">{isFb ? t('yourMessengerReply') : t('yourDm')}</span> {comment.privateReply}
          </p>
        )}
        {comment.lastError && (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">{comment.lastError}</p>
        )}

        {mode && (
          <div className="space-y-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={mode === 'reply' ? (isFb ? 8000 : 2200) : isFb ? FB_DM_MAX_CHARS : 1000}
              placeholder={mode === 'reply' ? t('replyPlaceholder') : isFb ? t('fbDmPlaceholder') : t('dmPlaceholder')}
              autoFocus
            />
            {mode === 'private' && (
              <p className={cn('text-xs text-muted-foreground', dmTooLong && 'text-destructive')}>{isFb ? t('fbDmHint') : t('dmHint')}</p>
            )}
            {text.includes(WA_LINK_PLACEHOLDER) && (
              <p className="text-xs text-muted-foreground">
                {mode === 'reply' && !isFb ? ti('linkHintPublicIg', { tag: WA_LINK_PLACEHOLDER }) : ti('linkHint', { tag: WA_LINK_PLACEHOLDER })}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!text.trim() || busy !== null || dmTooLong} onClick={() => void act(mode, text.trim())}>
                {busy === mode ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                {mode === 'reply' ? t('postReply') : isFb ? t('sendMessenger') : t('sendDm')}
              </Button>
              <Button size="sm" variant="outline" type="button" disabled={text.includes(WA_LINK_PLACEHOLDER)} onClick={addLink}>
                <Link2 className="mr-1.5 h-3.5 w-3.5" /> {ti('addLink')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}

        {!mode && (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setMode('reply')}>
              <MessageSquareReply className="mr-1.5 h-3.5 w-3.5" /> {t('replyPublicly')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!comment.canPrivateReply}
              title={comment.canPrivateReply ? undefined : comment.privateRepliedAt ? t('dmSentAlready') : t('dmTooLate')}
              onClick={() => setMode('private')}
            >
              <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> {isFb ? t('replyInMessenger') : t('replyByDm')}
            </Button>
            {comment.conversationId && (
              <Link href={`/inbox?c=${comment.conversationId}`} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
                {t('openChat')}
              </Link>
            )}
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(comment.hidden ? 'unhide' : 'hide')}>
              <EyeOff className="mr-1.5 h-3.5 w-3.5" /> {comment.hidden ? t('unhide') : t('hide')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void act(comment.done ? 'reopen' : 'done')}>
              {comment.done ? <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
              {comment.done ? t('reopen') : t('markDone')}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function CommentsPage() {
  const t = useTranslations('IgComments');
  const ti = useTranslations('Intent');
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [channel, setChannel] = useState<'all' | 'instagram' | 'facebook'>('all');
  const [intent, setIntent] = useState<IntentFilter>('all');
  const [data, setData] = useState<ListResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const query = useCallback(
    (s: 'open' | 'all', ch: 'all' | 'instagram' | 'facebook', it: IntentFilter) =>
      `/api/instagram/comments?status=${s}${ch === 'all' ? '' : `&channel=${ch}`}${it === 'all' ? '' : `&intent=${it}`}`,
    []
  );

  const load = useCallback(async (s: 'open' | 'all', ch: 'all' | 'instagram' | 'facebook', it: IntentFilter) => {
    const res = await fetch(query(s, ch, it)).catch(() => null);
    if (res?.ok) {
      setData((await res.json()) as ListResponse);
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, [query]);

  useEffect(() => {
    void (async () => {
      await load(status, channel, intent);
    })();
  }, [load, status, channel, intent]);

  async function more() {
    if (!data?.nextBefore) return;
    setLoadingMore(true);
    const res = await fetch(`${query(status, channel, intent)}&before=${encodeURIComponent(data.nextBefore)}`).catch(() => null);
    setLoadingMore(false);
    if (!res?.ok) return;
    const next = (await res.json()) as ListResponse;
    setData({ ...next, comments: [...data.comments, ...next.comments] });
  }

  function changed(c: IgComment) {
    setData((d) => {
      if (!d) return d;
      const was = d.comments.find((x) => x.id === c.id);
      const open = d.open + (was && was.done !== c.done ? (c.done ? -1 : 1) : 0);
      const comments = d.comments.map((x) => (x.id === c.id ? c : x));
      return { ...d, open, comments };
    });
  }

  return (
    <div>
      <PageHeader icon={MessageCircle} title={t('title')} description={t('description')} />
      {data && !data.connected && (
        <Card className="mt-6">
          <CardContent className="py-6 text-sm text-muted-foreground">
            {t('notConnected')}{' '}
            <Link href="/settings?tab=instagram" className="underline underline-offset-2">
              {t('connectLink')}
            </Link>{' '}
            ·{' '}
            <Link href="/settings?tab=messenger" className="underline underline-offset-2">
              {t('connectFacebookLink')}
            </Link>
          </CardContent>
        </Card>
      )}
      <Tabs defaultValue="comments" className="mt-6">
        <TabsList>
          <TabsTrigger value="comments">{t('tabComments', { count: data?.total ?? data?.open ?? 0 })}</TabsTrigger>
          <TabsTrigger value="rules">{t('tabRules')}</TabsTrigger>
        </TabsList>
        <TabsContent value="comments" className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {data?.instagram && data?.facebook && (
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'all' | 'instagram' | 'facebook')}
                aria-label={t('channelLabel')}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
              >
                <option value="all">{t('channelAll')}</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
              </select>
            )}
            {(data?.intentEnabled || intent !== 'all' || data?.comments.some((c) => c.intent)) && (
              <select
                value={intent}
                onChange={(e) => setIntent(e.target.value as IntentFilter)}
                aria-label={ti('filterLabel')}
                className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground"
              >
                <option value="all">{ti('filterAll')}</option>
                <option value="buying">{ti('filterBuying')}</option>
                {COMMENT_INTENTS.map((i) => (
                  <option key={i} value={i}>
                    {ti(`intents.${i}`)}
                  </option>
                ))}
              </select>
            )}
            {(['open', 'all'] as const).map((s) => (
              <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} onClick={() => setStatus(s)}>
                {s === 'open' ? t('filterOpen') : t('filterAll')}
                {data && <span className="ml-1 tabular-nums opacity-80">{s === 'open' ? data.open : (data.total ?? data.open)}</span>}
              </Button>
            ))}
          </div>
          {!data && failed ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('error')}</p>
          ) : !data ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
            </div>
          ) : data.comments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{status === 'open' ? t('emptyOpen') : t('emptyAll')}</p>
          ) : (
            <>
              {data.comments.map((c) => (
                <CommentCard key={c.id} comment={c} onChanged={changed} />
              ))}
              {data.nextBefore && (
                <Button variant="outline" size="sm" disabled={loadingMore} onClick={() => void more()}>
                  {loadingMore && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                  {t('loadMore')}
                </Button>
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="rules" className="mt-4">
          <CommentRules connected={data?.connected ?? false} instagram={data?.instagram ?? false} facebook={data?.facebook ?? false} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
