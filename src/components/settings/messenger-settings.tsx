'use client';

// Settings → Messenger: connect a Facebook Page so its Messenger chats
// arrive in the inbox. Takes a Page access token generated in the Meta
// app dashboard; one-click login comes later.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Copy, Loader2, Unplug } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { MessengerGlyph } from '@/components/inbox/channel-badge';
import { SettingsPanelHead } from './settings-panel-head';

interface PageStatus {
  webhookUrl: string;
  page: {
    pageId: string;
    name: string | null;
    pictureUrl: string | null;
    status: 'connected' | 'disconnected';
    lastError: string | null;
    connectedAt: string | null;
    verifyToken: string | null;
    aiReplies: boolean;
    automations: boolean;
  } | null;
}

function CopyField({ label, value, copyLabel, copiedLabel }: { label: string; value: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
          {copied ? copiedLabel : copyLabel}
        </Button>
      </div>
    </div>
  );
}

export function MessengerSettings() {
  const t = useTranslations('MessengerSettings');
  const [data, setData] = useState<PageStatus | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [optionSaving, setOptionSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/messenger/config').catch(() => null);
    if (res?.status === 403) {
      setForbidden(true);
      return;
    }
    if (res?.ok) setData((await res.json()) as PageStatus);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function connect() {
    setBusy('connect');
    const res = await fetch('/api/messenger/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.trim() }),
    }).catch(() => null);
    setBusy(null);
    const body = (await res?.json().catch(() => ({}))) as PageStatus & { error?: string; message?: string }
    if (!res?.ok) {
      const key = body?.error ?? 'generic';
      toast.error(key === 'facebook_rejected' && body.message ? body.message : t.has(`errors.${key}`) ? t(`errors.${key}`) : t('errors.generic'));
      return;
    }
    setToken('');
    setReplacing(false);
    setData(body);
    toast.success(t('connectedToast'));
  }

  async function changeOption(patch: { aiReplies?: boolean; automations?: boolean }) {
    if (!data?.page) return;
    const before = data;
    setData({ ...data, page: { ...data.page, ...patch } });
    setOptionSaving(true);
    const res = await fetch('/api/messenger/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => null);
    setOptionSaving(false);
    if (!res?.ok) {
      setData(before);
      toast.error(t('errors.generic'));
      return;
    }
    setData((await res.json()) as PageStatus);
    toast.success(t('optionsSaved'));
  }

  async function disconnect() {
    setBusy('disconnect');
    const res = await fetch('/api/messenger/config', { method: 'DELETE' }).catch(() => null);
    setBusy(null);
    setConfirm(false);
    if (!res?.ok) {
      toast.error(t('errors.generic'));
      return;
    }
    setData((await res.json()) as PageStatus);
    toast.success(t('disconnectedToast'));
  }

  const account = data?.page ?? null;
  const connected = account?.status === 'connected';
  const handle = account?.name || (account?.pageId ? `Page ${account.pageId}` : '');

  const tokenForm = (
    <div className="space-y-2">
      <Label htmlFor="fb-page-token">{t('accessLabel')}</Label>
      <Input
        id="fb-page-token"
        // A text box shown as dots, so Chrome's password manager doesn't
        // offer or auto-fill a saved password here.
        type="text"
        name="fb-page-access"
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
        spellCheck={false}
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder={t('accessPlaceholder')}
        className="font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">{t('accessHelp')}</p>
      <div className="flex gap-2 pt-1">
        <Button onClick={() => void connect()} disabled={busy !== null || token.trim().length < 20}>
          {busy === 'connect' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {busy === 'connect' ? t('connecting') : t('connect')}
        </Button>
        {replacing && (
          <Button variant="ghost" onClick={() => setReplacing(false)}>
            {t('cancel')}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <SettingsPanelHead title={t('title')} description={t('desc')} />

      {forbidden ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">{t('notAdmin')}</CardContent>
        </Card>
      ) : !data ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('loading')}
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessengerGlyph className="h-4 w-4 text-[#0866ff]" />
                {t('accountTitle')}
              </CardTitle>
              <CardDescription>
                {connected ? t('connectedAs', { handle }) : account ? t('disconnectedAs', { handle }) : t('notConnected')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {account && (
                <div className="flex items-center gap-3">
                  {account.pictureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={account.pictureUrl} alt="" className="h-11 w-11 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
                      <MessengerGlyph className="h-5 w-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-medium text-foreground">{account.name || handle}</p>
                    <p className="text-xs text-muted-foreground">
                      {connected ? t('statusConnected') : t('statusDisconnected')}
                    </p>
                  </div>
                </div>
              )}
              {account?.lastError && (
                <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  {t('lastError', { message: account.lastError })}
                </p>
              )}

              {connected && !replacing ? (
                <div className="flex flex-wrap gap-2">
                  <Link href="/inbox?filter=messenger" className={buttonVariants({ size: 'sm' })}>
                    {t('openChats')}
                  </Link>
                  <Button variant="outline" size="sm" onClick={() => setReplacing(true)}>
                    {t('replaceAccess')}
                  </Button>
                  <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(true)}>
                    <Unplug className="mr-1.5 h-3.5 w-3.5" />
                    {t('disconnect')}
                  </Button>
                </div>
              ) : (
                tokenForm
              )}
            </CardContent>
          </Card>

          {connected && account && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('optionsTitle')}</CardTitle>
                <CardDescription>{t('optionsDesc')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-foreground">{t('aiTitle')}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('aiHelp')}{' '}
                      <Link href="/agents" className="underline underline-offset-2">
                        {t('aiLink')}
                      </Link>
                    </p>
                  </div>
                  <Switch
                    checked={account.aiReplies}
                    disabled={optionSaving}
                    onCheckedChange={(v) => void changeOption({ aiReplies: v })}
                    aria-label={t('aiTitle')}
                  />
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-foreground">{t('autoTitle')}</p>
                    <p className="text-xs text-muted-foreground">{t('autoHelp')}</p>
                  </div>
                  <Switch
                    checked={account.automations}
                    disabled={optionSaving}
                    onCheckedChange={(v) => void changeOption({ automations: v })}
                    aria-label={t('autoTitle')}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('setupTitle')}</CardTitle>
              <CardDescription>{t('setupDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
                <li>{t('step1')}</li>
                <li>{t('step2')}</li>
                <li>{t('step3')}</li>
                <li>{t('step4')}</li>
                <li>{t('step5')}</li>
              </ol>
              <CopyField label={t('callbackUrl')} value={data.webhookUrl} copyLabel={t('copy')} copiedLabel={t('copied')} />
              {account?.verifyToken ? (
                <CopyField label={t('verifyCode')} value={account.verifyToken} copyLabel={t('copy')} copiedLabel={t('copied')} />
              ) : (
                <p className="text-xs text-muted-foreground">{t('verifyCodeLater')}</p>
              )}
              <p className="text-xs text-muted-foreground">{t('reviewNote')}</p>
            </CardContent>
          </Card>
        </>
      )}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('disconnectTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('disconnectDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void disconnect()} disabled={busy === 'disconnect'}>
              {t('disconnect')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
