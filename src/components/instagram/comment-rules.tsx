'use client';

// Comment auto-replies for Instagram (roadmap #35, phase 3) and Facebook
// Page posts (#53, part 3). A rule answers matching comments publicly,
// privately (Instagram DM or Messenger message), or both.

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { InstagramGlyph, MessengerGlyph } from '@/components/inbox/channel-badge';

type RuleChannel = 'instagram' | 'facebook';

interface Rule {
  id: string;
  channel?: RuleChannel;
  name: string;
  keywords: string[];
  media_id: string | null;
  media_label: string | null;
  public_reply: string | null;
  private_reply: string | null;
  is_active: boolean;
  times_used: number;
}

interface Media {
  id: string;
  permalink: string | null;
  caption: string | null;
  thumbUrl: string | null;
}

interface Draft {
  id: string | null;
  channel: RuleChannel;
  name: string;
  keywords: string;
  media_id: string | null;
  media_label: string | null;
  public_reply: string;
  private_reply: string;
  is_active: boolean;
}

const EMPTY: Draft = { id: null, channel: 'instagram', name: '', keywords: '', media_id: null, media_label: null, public_reply: '', private_reply: '', is_active: true };
const bytes = (s: string) => new TextEncoder().encode(s).length;

function RuleDialog({
  draft,
  channels,
  onClose,
  onSaved,
}: {
  draft: Draft;
  channels: RuleChannel[];
  onClose: () => void;
  onSaved: (r: Rule) => void;
}) {
  const t = useTranslations('IgComments');
  const [form, setForm] = useState<Draft>(draft);
  const [saving, setSaving] = useState(false);
  const [media, setMedia] = useState<Media[] | null>(null);
  const [picking, setPicking] = useState(false);
  const set = (patch: Partial<Draft>) => setForm((f) => ({ ...f, ...patch }));

  async function loadMedia() {
    setPicking(true);
    if (media) return;
    const res = await fetch(`/api/instagram/media${form.channel === 'facebook' ? '?channel=facebook' : ''}`).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { media?: Media[]; message?: string };
    if (!res?.ok) {
      toast.error(body?.message ?? t('error'));
      setPicking(false);
      return;
    }
    setMedia(body.media ?? []);
  }

  async function save() {
    setSaving(true);
    const res = await fetch(form.id ? `/api/instagram/comment-rules/${form.id}` : '/api/instagram/comment-rules', {
      method: form.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: form.channel,
        name: form.name,
        keywords: form.keywords,
        media_id: form.media_id,
        media_label: form.media_label,
        public_reply: form.public_reply,
        private_reply: form.private_reply,
        is_active: form.is_active,
      }),
    }).catch(() => null);
    setSaving(false);
    const body = (await res?.json().catch(() => ({}))) as { rule?: Rule; error?: string };
    if (!res?.ok || !body.rule) {
      const key = body?.error ?? 'error';
      toast.error(t.has(`ruleErrors.${key}`) ? t(`ruleErrors.${key}`) : t('error'));
      return;
    }
    onSaved(body.rule);
    toast.success(t('ruleSaved'));
  }

  const isFb = form.channel === 'facebook';
  const dmTooLong = isFb ? form.private_reply.trim().length > 1000 : bytes(form.private_reply.trim()) > 1000;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{form.id ? t('editRule') : t('newRule')}</DialogTitle>
          <DialogDescription>{t('ruleDialogDesc', { username: '{username}' })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-1">
          {channels.length > 1 && !form.id && (
            <div className="space-y-1.5">
              <Label>{t('ruleChannel')}</Label>
              <div className="flex gap-2">
                {channels.map((c) => (
                  <Button
                    key={c}
                    size="sm"
                    type="button"
                    variant={form.channel === c ? 'default' : 'outline'}
                    onClick={() => {
                      set({ channel: c, media_id: null, media_label: null });
                      setMedia(null);
                      setPicking(false);
                    }}
                  >
                    {c === 'facebook' ? <MessengerGlyph className="mr-1.5 h-3.5 w-3.5" /> : <InstagramGlyph className="mr-1.5 h-3.5 w-3.5" />}
                    {c === 'facebook' ? 'Facebook' : 'Instagram'}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="rule-name">{t('ruleName')}</Label>
            <Input id="rule-name" value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder={t('ruleNamePlaceholder')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rule-keywords">{t('words')}</Label>
            <Input id="rule-keywords" value={form.keywords} onChange={(e) => set({ keywords: e.target.value })} placeholder={t('wordsPlaceholder')} />
            <p className="text-xs text-muted-foreground">{t('wordsHelp')}</p>
          </div>
          <div className="space-y-1.5">
            <Label>{t('whichPosts')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" type="button" variant={form.media_id ? 'outline' : 'default'} onClick={() => { set({ media_id: null, media_label: null }); setPicking(false); }}>
                {t('allPosts')}
              </Button>
              <Button size="sm" type="button" variant={form.media_id ? 'default' : 'outline'} onClick={() => void loadMedia()}>
                {form.media_id ? (form.media_label ?? t('onePost')) : t('choosePost')}
              </Button>
            </div>
            {picking && (
              <div className="grid grid-cols-4 gap-2 pt-1 sm:grid-cols-6">
                {!media ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : media.length === 0 ? (
                  <p className="col-span-full text-xs text-muted-foreground">{t('noPosts')}</p>
                ) : (
                  media.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      title={m.caption ?? ''}
                      onClick={() => { set({ media_id: m.id, media_label: (m.caption ?? '').slice(0, 60) || t('onePost') }); setPicking(false); }}
                      className={cn(
                        'aspect-square overflow-hidden rounded-md border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        form.media_id === m.id ? 'border-primary ring-2 ring-primary' : 'border-border'
                      )}
                    >
                      {m.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.thumbUrl} alt={m.caption ?? ''} className="h-full w-full object-cover" />
                      ) : (
                        <span className="line-clamp-3 p-1 text-[10px] text-muted-foreground">{m.caption ?? m.id}</span>
                      )}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rule-public">{t('publicReply')}</Label>
            <Textarea id="rule-public" rows={2} maxLength={2200} value={form.public_reply} onChange={(e) => set({ public_reply: e.target.value })} placeholder={t('publicReplyPlaceholder', { username: '{username}' })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rule-private">{t('privateReply')}</Label>
            <Textarea id="rule-private" rows={3} maxLength={1000} value={form.private_reply} onChange={(e) => set({ private_reply: e.target.value })} placeholder={t('privateReplyPlaceholder')} />
            <p className={cn('text-xs text-muted-foreground', dmTooLong && 'text-destructive')}>
              {isFb ? t('fbPrivateReplyHelp') : t('privateReplyHelp')}
            </p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="rule-active">{t('ruleOn')}</Label>
            <Switch id="rule-active" checked={form.is_active} onCheckedChange={(v) => set({ is_active: v })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button
            disabled={saving || !form.name.trim() || (!form.public_reply.trim() && !form.private_reply.trim()) || dmTooLong}
            onClick={() => void save()}
          >
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {t('saveRule')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CommentRules({
  connected,
  instagram = true,
  facebook = false,
}: {
  connected: boolean;
  instagram?: boolean;
  facebook?: boolean;
}) {
  const channels: RuleChannel[] = [...(instagram ? (['instagram'] as const) : []), ...(facebook ? (['facebook'] as const) : [])];
  const t = useTranslations('IgComments');
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/instagram/comment-rules').catch(() => null);
    if (!res?.ok) return;
    const body = (await res.json()) as { rules: Rule[]; canEdit: boolean };
    setRules(body.rules);
    setCanEdit(body.canEdit);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function toggle(rule: Rule, on: boolean) {
    setRules((rs) => rs?.map((r) => (r.id === rule.id ? { ...r, is_active: on } : r)) ?? rs);
    const res = await fetch(`/api/instagram/comment-rules/${rule.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...rule, is_active: on }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error(t('error'));
      void load();
    }
  }

  async function remove(rule: Rule) {
    const res = await fetch(`/api/instagram/comment-rules/${rule.id}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      toast.error(t('error'));
      return;
    }
    setRules((rs) => rs?.filter((r) => r.id !== rule.id) ?? rs);
    toast.success(t('ruleDeleted'));
  }

  if (!rules) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-sm text-muted-foreground">{t('rulesIntro')}</p>
        {canEdit && (
          <Button size="sm" disabled={!connected} onClick={() => setDraft({ ...EMPTY, channel: channels[0] ?? 'instagram' })}>
            <Plus className="mr-1.5 h-4 w-4" /> {t('newRule')}
          </Button>
        )}
      </div>
      {rules.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t('noRules')}</p>
      ) : (
        rules.map((rule) => (
          <Card key={rule.id}>
            <CardContent className="space-y-2 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-medium text-foreground">
                    {rule.channel === 'facebook' ? (
                      <MessengerGlyph className="h-3.5 w-3.5 text-[#0866ff]" />
                    ) : (
                      <InstagramGlyph className="h-3.5 w-3.5 text-pink-500" />
                    )}
                    {rule.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {rule.keywords.length ? t('whenContains', { words: rule.keywords.join(', ') }) : t('whenAny')}
                    {' · '}
                    {rule.media_id ? t('onThePost', { post: rule.media_label ?? t('onePost') }) : t('onAllPosts')}
                    {' · '}
                    {t('used', { count: rule.times_used })}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canEdit && (
                    <>
                      <Switch checked={rule.is_active} onCheckedChange={(v) => void toggle(rule, v)} aria-label={t('ruleOn')} />
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t('editRule')}
                        onClick={() =>
                          setDraft({
                            id: rule.id,
                            channel: rule.channel ?? 'instagram',
                            name: rule.name,
                            keywords: rule.keywords.join(', '),
                            media_id: rule.media_id,
                            media_label: rule.media_label,
                            public_reply: rule.public_reply ?? '',
                            private_reply: rule.private_reply ?? '',
                            is_active: rule.is_active,
                          })
                        }
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" aria-label={t('deleteRule')} onClick={() => void remove(rule)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {rule.public_reply && (
                <p className="rounded-md bg-muted/60 px-3 py-2 text-xs"><span className="font-medium">{t('publicReply')}:</span> {rule.public_reply}</p>
              )}
              {rule.private_reply && (
                <p className="rounded-md bg-muted/60 px-3 py-2 text-xs"><span className="font-medium">{t('privateReply')}:</span> {rule.private_reply}</p>
              )}
            </CardContent>
          </Card>
        ))
      )}
      {draft && (
        <RuleDialog
          draft={draft}
          channels={channels}
          onClose={() => setDraft(null)}
          onSaved={(saved) => {
            setRules((rs) => {
              const list = rs ?? [];
              return list.some((r) => r.id === saved.id) ? list.map((r) => (r.id === saved.id ? saved : r)) : [...list, saved];
            });
            setDraft(null);
          }}
        />
      )}
    </div>
  );
}
