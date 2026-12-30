'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Loader2, Plus, QrCode as QrIcon, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { QrCode } from '@/components/links/qr-code';
import { SettingsPanelHead } from './settings-panel-head';
import type { PhoneHealth } from '@/lib/whatsapp/phone-health';
import {
  isValidWaPhone,
  phoneDigits,
  randomSuffix,
  SLUG_PATTERN,
  slugify,
  waMeUrl,
  widgetSnippet,
  type WidgetPosition,
} from '@/lib/wa-links';
import { BRAND } from '@/lib/brand';

interface WaLink {
  id: string;
  slug: string;
  label: string;
  phone: string;
  message: string | null;
  clicks: number;
  last_click_at: string | null;
  created_at: string;
  /** New leads whose first message matched this link's message. */
  contacts?: { count: number }[];
}

function useCopy() {
  const t = useTranslations('LinksPanel');
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      toast.error(t('copyFailed'));
    }
  }, [t]);
  return { copied, copy };
}

function CopyButton({ id, text, copied, copy, label }: {
  id: string;
  text: string;
  copied: string | null;
  copy: (key: string, text: string) => void;
  label?: string;
}) {
  const t = useTranslations('LinksPanel');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => copy(id, text)}
      className="shrink-0 border-border text-muted-foreground hover:bg-muted"
    >
      {copied === id ? <Check className="h-3.5 w-3.5 text-status-good" /> : <Copy className="h-3.5 w-3.5" />}
      {copied === id ? t('copied') : (label ?? t('copy'))}
    </Button>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="mt-0.5 max-w-[62ch] text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-foreground">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function LinksPanel() {
  const { user, accountId } = useAuth();
  const { copied, copy } = useCopy();
  const t = useTranslations('LinksPanel');
  const format = useFormatter();
  const [origin, setOrigin] = useState(BRAND.url);

  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(() => t('defaultMessage'));

  const [links, setLinks] = useState<WaLink[] | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [suffix, setSuffix] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [creating, setCreating] = useState(false);
  const [openQr, setOpenQr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const [greeting, setGreeting] = useState(() => t('defaultGreeting'));
  const [buttonText, setButtonText] = useState(() => t('defaultButton'));
  const [color, setColor] = useState('#1f9d55');
  const [position, setPosition] = useState<WidgetPosition>('right');
  const [delay, setDelay] = useState(4);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the site's address is only known in the browser
    setOrigin(window.location.origin);
    let cancelled = false;
    fetch('/api/whatsapp/health')
      .then((r) => (r.ok ? (r.json() as Promise<PhoneHealth>) : null))
      .then((h) => {
        if (!cancelled && h?.displayPhoneNumber) setPhone((p) => p || phoneDigits(h.displayPhoneNumber));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadLinks = useCallback(async () => {
    if (!accountId) return;
    const { data, error } = await createClient()
      .from('wa_links')
      .select('id, slug, label, phone, message, clicks, last_click_at, created_at, contacts(count)')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false });
    if (error) {
      toast.error(t('loadFailed', { error: error.message }));
      setLinks([]);
      return;
    }
    setLinks(data ?? []);
  }, [accountId, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list once the workspace is known
    loadLinks();
  }, [loadLinks]);

  const digits = phoneDigits(phone);
  const phoneOk = isValidWaPhone(digits);
  const chatLink = phoneOk ? waMeUrl(digits, message) : '';

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- random part made once on the client
    setSuffix(randomSuffix());
  }, []);
  const base = slugify(newLabel);
  const autoSlug = newLabel.trim() && suffix ? (base.length >= 3 ? `${base}-${suffix}` : `chat-${suffix}`) : '';
  const slug = slugTouched ? newSlug : autoSlug;
  const slugOk = SLUG_PATTERN.test(slug);

  async function createLink() {
    if (!accountId || !user) return;
    if (!phoneOk) {
      toast.error(t('needPhone'));
      return;
    }
    if (!newLabel.trim() || !slugOk) return;
    setCreating(true);
    const { error } = await createClient()
      .from('wa_links')
      .insert({
        account_id: accountId,
        slug,
        label: newLabel.trim(),
        phone: digits,
        message: (newMessage || message).trim() || null,
        created_by: user.id,
      });
    setCreating(false);
    if (error) {
      toast.error(error.code === '23505' ? t('slugTaken') : t('createFailed', { error: error.message }));
      return;
    }
    toast.success(t('created'));
    setNewLabel('');
    setNewSlug('');
    setSlugTouched(false);
    setSuffix(randomSuffix());
    setNewMessage('');
    loadLinks();
  }

  async function deleteLink(id: string) {
    const { error } = await createClient().from('wa_links').delete().eq('id', id);
    setConfirmDelete(null);
    if (error) {
      toast.error(t('deleteFailed', { error: error.message }));
      return;
    }
    toast.success(t('deleted'));
    setLinks((l) => (l ?? []).filter((x) => x.id !== id));
  }

  const snippet = useMemo(
    () =>
      phoneOk
        ? widgetSnippet(origin, { phone: digits, message, greeting, buttonText, color, position, delay })
        : '',
    [origin, digits, phoneOk, message, greeting, buttonText, color, position, delay],
  );

  return (
    <div>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />

      <div className="space-y-5">
        <Section
          title={t('chatLink')}
          description={t('chatLinkDesc')}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('phone')} hint={t('phoneHint')}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="919830012345" />
            </Field>
            <Field label={t('message')} hint={t('messageHint')}>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={1000} />
            </Field>
          </div>
          {!phoneOk ? (
            <p className="text-sm text-muted-foreground">{t('enterPhone')}</p>
          ) : (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground">
                    {chatLink}
                  </code>
                  <CopyButton id="chat" text={chatLink} copied={copied} copy={copy} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('useIt')}
                </p>
              </div>
              <QrCode value={chatLink} label={t('qrLabel')} filename="whatsapp-chat-qr.png" />
            </div>
          )}
        </Section>

        <Section
          title={t('shortLinks')}
          description={t('shortLinksDesc')}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('whatFor')}>
              <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder={t('whatForPlaceholder')} maxLength={80} />
            </Field>
            <Field label={t('linkName')} hint={slug && !slugOk ? t('slugRule') : `${origin.replace(/^https?:\/\//, '')}/l/${slug || '…'}`}>
              <Input
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                }}
                placeholder={t('slugPlaceholder')}
                maxLength={40}
              />
            </Field>
          </div>
          <Field label={t('message')} hint={t('linkMessageHint')}>
            <Textarea value={newMessage} onChange={(e) => setNewMessage(e.target.value)} rows={2} maxLength={1000} placeholder={message} />
            <p className="text-xs text-muted-foreground">
              {t('credited')}
            </p>
          </Field>
          <Button onClick={createLink} disabled={creating || !newLabel.trim() || !slugOk || !phoneOk}>
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {t('create')}
          </Button>

          {links === null ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : links.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noLinks')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {links.map((l) => {
                const url = `${origin}/l/${l.slug}`;
                return (
                  <li key={l.id} className="space-y-3 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{l.label}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {url.replace(/^https?:\/\//, '')} ·{' '}
                          <span className="tabular-nums">{t('opens', { count: l.clicks })}</span>,{' '}
                          <span className="tabular-nums">{t('leads', { count: l.contacts?.[0]?.count ?? 0 })}</span>
                          {l.last_click_at ? `, ${t('last', { date: format.dateTime(new Date(l.last_click_at), { dateStyle: 'medium' }) })}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <CopyButton id={l.id} text={url} copied={copied} copy={copy} />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-expanded={openQr === l.id}
                          onClick={() => setOpenQr((o) => (o === l.id ? null : l.id))}
                          className="border-border text-muted-foreground hover:bg-muted"
                        >
                          <QrIcon className="h-3.5 w-3.5" />
                          {t('qr')}
                        </Button>
                        {confirmDelete === l.id ? (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setConfirmDelete(null)} className="border-border">
                              {t('keep')}
                            </Button>
                            <Button size="sm" onClick={() => deleteLink(l.id)} className="bg-red-600 text-white hover:bg-red-700">
                              {t('deleteLink')}
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={t('deleteAria', { name: l.label })}
                            onClick={() => setConfirmDelete(l.id)}
                            className="border-border text-muted-foreground hover:bg-muted"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {confirmDelete === l.id && (
                      <p className="text-xs text-destructive">
                        {t('deleteWarn')}
                      </p>
                    )}
                    {openQr === l.id && <QrCode value={url} label={t('qrFor', { name: l.label })} filename={`${l.slug}-qr.png`} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          title={t('widget')}
          description={t('widgetDesc')}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('bubble')} hint={t('bubbleHint')}>
              <Input value={greeting} onChange={(e) => setGreeting(e.target.value)} maxLength={140} />
            </Field>
            <Field label={t('buttonText')} hint={t('buttonTextHint')}>
              <Input value={buttonText} onChange={(e) => setButtonText(e.target.value)} maxLength={30} />
            </Field>
            <Field label={t('colour')}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label={t('colour')}
                  className="h-9 w-12 cursor-pointer rounded-md border border-border bg-transparent"
                />
                <Input value={color} onChange={(e) => setColor(e.target.value)} maxLength={7} className="w-28" />
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('corner')}>
                <select
                  value={position}
                  onChange={(e) => setPosition(e.target.value as WidgetPosition)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
                >
                  <option value="right">{t('bottomRight')}</option>
                  <option value="left">{t('bottomLeft')}</option>
                </select>
              </Field>
              <Field label={t('after')} hint={t('afterHint')}>
                <Input
                  type="number"
                  min={0}
                  max={120}
                  value={delay}
                  onChange={(e) => setDelay(Math.max(0, Math.min(120, Number(e.target.value) || 0)))}
                />
              </Field>
            </div>
          </div>

          {!phoneOk ? (
            <p className="text-sm text-muted-foreground">{t('enterPhoneCode')}</p>
          ) : (
            <div className="space-y-3">
              <div className="relative h-40 overflow-hidden rounded-lg border border-dashed border-border bg-muted/40" aria-hidden>
                <span className="absolute left-3 top-2 text-xs text-muted-foreground">{t('preview')}</span>
                <div className={`absolute bottom-3 flex flex-col gap-2 ${position === 'left' ? 'left-3 items-start' : 'right-3 items-end'}`}>
                  {greeting.trim() && delay > 0 && (
                    <div className="max-w-[220px] rounded-xl bg-white px-3 py-2 text-xs text-gray-900 shadow-md">{greeting}</div>
                  )}
                  <div
                    className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold shadow-md"
                    style={{ background: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1f9d55', color: '#fff' }}
                  >
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z" />
                      <path d="M8.5 10h7M8.5 13.5h4.5" />
                    </svg>
                    {buttonText.trim()}
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground">
                  {snippet}
                </code>
                <CopyButton id="widget" text={snippet} copied={copied} copy={copy} label={t('copyCode')} />
              </div>
              <p className="text-xs text-muted-foreground">
                {t('widgetNote')}
              </p>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
