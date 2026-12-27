'use client';

// Settings → Instagram (roadmap #35): connect an Instagram professional
// account so its DMs arrive in the inbox. Phase 1 takes a long-lived
// token generated in the Meta app dashboard; one-click login comes later.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Copy, Loader2, Unplug } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { InstagramGlyph } from '@/components/inbox/channel-badge';
import { SettingsPanelHead } from './settings-panel-head';
import { InstagramOptionsCard } from './instagram-options-card';

interface IgStatus {
  webhookUrl: string;
  account: {
    igUserId: string;
    username: string | null;
    name: string | null;
    pictureUrl: string | null;
    status: 'connected' | 'disconnected';
    lastError: string | null;
    tokenExpiresAt: string | null;
    connectedAt: string | null;
    verifyToken: string | null;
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

export function InstagramSettings() {
  const t = useTranslations('InstagramSettings');
  const format = useFormatter();
  const [data, setData] = useState<IgStatus | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [replacing, setReplacing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/instagram/config').catch(() => null);
    if (res?.status === 403) {
      setForbidden(true);
      return;
    }
    if (res?.ok) setData((await res.json()) as IgStatus);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function connect() {
    setBusy('connect');
    const res = await fetch('/api/instagram/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.trim() }),
    }).catch(() => null);
    setBusy(null);
    const body = (await res?.json().catch(() => ({}))) as IgStatus & { error?: string; message?: string }
    if (!res?.ok) {
      const key = body?.error ?? 'generic';
      toast.error(key === 'instagram_rejected' && body.message ? body.message : t.has(`errors.${key}`) ? t(`errors.${key}`) : t('errors.generic'));
      return;
    }
    setToken('');
    setReplacing(false);
    setData(body);
    toast.success(t('connectedToast'));
  }

  async function disconnect() {
    setBusy('disconnect');
    const res = await fetch('/api/instagram/config', { method: 'DELETE' }).catch(() => null);
    setBusy(null);
    setConfirm(false);
    if (!res?.ok) {
      toast.error(t('errors.generic'));
      return;
    }
    setData((await res.json()) as IgStatus);
    toast.success(t('disconnectedToast'));
  }

  const account = data?.account ?? null;
  const connected = account?.status === 'connected';
  const handle = account?.username ? `@${account.username}` : account?.name ?? '';

  const tokenForm = (
    <div className="space-y-2">
      <Label htmlFor="ig-token">{t('accessLabel')}</Label>
      <Input
        id="ig-token"
        // A text box shown as dots, so Chrome's password manager doesn't
        // offer or auto-fill a saved password here.
        type="text"
        name="ig-access"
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
                <InstagramGlyph className="h-4 w-4 text-[#d62976]" />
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
                      <InstagramGlyph className="h-5 w-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-medium text-foreground">{account.name || handle}</p>
                    <p className="text-xs text-muted-foreground">
                      {connected
                        ? account.tokenExpiresAt
                          ? t('renewsBy', { date: format.dateTime(new Date(account.tokenExpiresAt), { dateStyle: 'medium' }) })
                          : t('statusConnected')
                        : t('statusDisconnected')}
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
                  <Link href="/inbox?filter=instagram" className={buttonVariants({ size: 'sm' })}>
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

          {connected && <InstagramOptionsCard />}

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
