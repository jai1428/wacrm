'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { CheckCircle2, History, Loader2, RefreshCw, TriangleAlert, Wallet } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface SpendSettings {
  adAccountId: string;
  accountName: string | null;
  currency: string | null;
  hasOwnAccess: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  historyFrom: string | null;
}

interface State {
  connected: boolean;
  settings: SpendSettings | null;
  canEdit: boolean;
}

/** Connect the Meta ad account whose spend the Ads report compares with sales (roadmap #61). */
export function AdSpendCard({ onChanged }: { onChanged: () => void }) {
  const t = useTranslations('AdSpend');
  const format = useFormatter();
  const [state, setState] = useState<State | null>(null);
  const [editing, setEditing] = useState(false);
  const [adAccountId, setAdAccountId] = useState('');
  const [access, setAccess] = useState('');
  const [showAccess, setShowAccess] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'sync' | 'history' | 'disconnect' | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ads/spend')
      .then((r) => (r.ok ? (r.json() as Promise<State>) : null))
      .then((d) => {
        if (!cancelled && d) setState(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) return null;
  const s = state.settings;

  async function connect() {
    setBusy('connect');
    const res = await fetch('/api/ads/spend', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adAccountId, access: access.trim() || undefined }),
    }).catch(() => null);
    setBusy(null);
    const body = (await res?.json().catch(() => ({}))) as {
      error?: string;
      detail?: string;
      settings?: SpendSettings | null;
      synced?: number | null;
      syncError?: string | null;
    };
    if (!res?.ok) {
      const msg =
        body.error === 'bad_id'
          ? t('badId')
          : body.error === 'bad_access'
            ? t('badAccess')
            : body.error === 'no_access'
              ? t('noAccess')
              : body.detail || t('failed');
      toast.error(msg);
      return;
    }
    setState((prev) => (prev ? { ...prev, connected: true, settings: body.settings ?? null } : prev));
    setEditing(false);
    setAccess('');
    if (body.syncError) toast.error(body.syncError);
    else toast.success(t('connected'));
    onChanged();
  }

  async function sync() {
    setBusy('sync');
    const res = await fetch('/api/ads/spend/sync', { method: 'POST' }).catch(() => null);
    setBusy(null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string; settings?: SpendSettings | null; rows?: number };
    if (body.settings) setState((prev) => (prev ? { ...prev, settings: body.settings ?? prev.settings } : prev));
    if (!res?.ok) {
      toast.error(body.error || t('failed'));
      return;
    }
    toast.success(t('refreshed'));
    onChanged();
  }

  async function loadHistory() {
    setBusy('history');
    // Each call reads what fits in under a minute; keep going until done (at most 8 calls).
    for (let i = 0; i < 8; i++) {
      const res = await fetch('/api/ads/spend/history', { method: 'POST' }).catch(() => null);
      const body = (await res?.json().catch(() => ({}))) as { error?: string; done?: boolean; settings?: SpendSettings | null };
      if (body.settings) setState((prev) => (prev ? { ...prev, settings: body.settings ?? prev.settings } : prev));
      if (!res?.ok) {
        setBusy(null);
        toast.error(body.error || t('failed'));
        return;
      }
      if (body.done) break;
    }
    setBusy(null);
    toast.success(t('historyLoaded'));
    onChanged();
  }

  async function disconnect() {
    setBusy('disconnect');
    const res = await fetch('/api/ads/spend', { method: 'DELETE' }).catch(() => null);
    setBusy(null);
    setConfirmOff(false);
    if (!res?.ok) {
      toast.error(t('failed'));
      return;
    }
    setState((prev) => (prev ? { ...prev, connected: false, settings: null } : prev));
    toast.success(t('disconnected'));
    onChanged();
  }

  const form = (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="ad-account-id">{t('accountId')}</Label>
        <Input
          id="ad-account-id"
          value={adAccountId}
          onChange={(e) => setAdAccountId(e.target.value)}
          placeholder="act_1234567890"
          autoComplete="off"
          className="max-w-sm"
        />
        <p className="text-xs text-muted-foreground">{t('accountIdHelp')}</p>
      </div>
      {showAccess ? (
        <div className="space-y-1.5">
          <Label htmlFor="ad-access">{t('ownAccess')}</Label>
          <Input
            id="ad-access"
            type="password"
            value={access}
            onChange={(e) => setAccess(e.target.value)}
            autoComplete="off"
            className="max-w-sm"
          />
          <p className="text-xs text-muted-foreground">{t('ownAccessHelp')}</p>
        </div>
      ) : (
        <button type="button" className="text-xs font-medium text-primary underline-offset-4 hover:underline" onClick={() => setShowAccess(true)}>
          {t('ownAccessShow')}
        </button>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy !== null || !adAccountId.trim()} onClick={() => void connect()}>
          {busy === 'connect' && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
          {busy === 'connect' ? t('connecting') : t('connect')}
        </Button>
        {state.connected && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            {t('cancel')}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="size-4 text-primary" aria-hidden /> {t('title')}
        </CardTitle>
        <CardDescription className="max-w-[70ch]">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!state.connected || !s ? (
          state.canEdit ? (
            form
          ) : (
            <p className="text-sm text-muted-foreground">{t('askAdmin')}</p>
          )
        ) : editing ? (
          form
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                  {s.accountName || t('account')} <span className="font-normal text-muted-foreground">· act_{s.adAccountId}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {s.currency ? t('currency', { currency: s.currency }) : null}
                  {s.currency ? ' · ' : ''}
                  {s.hasOwnAccess ? t('usingOwn') : t('usingWhatsApp')}
                  {' · '}
                  {s.lastSyncedAt ? t('lastSync', { when: format.relativeTime(new Date(s.lastSyncedAt)) }) : t('neverSynced')}
                  {' · '}
                  {s.historyFrom
                    ? t('historyFrom', { date: format.dateTime(new Date(`${s.historyFrom}T00:00:00`), { day: 'numeric', month: 'short', year: 'numeric' }) })
                    : t('historyRecent')}
                </p>
              </div>
              {state.canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void loadHistory()}>
                    {busy === 'history' ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <History className="mr-1.5 size-3.5" />}
                    {busy === 'history' ? t('historyLoading') : t('historyLoad')}
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void sync()}>
                    {busy === 'sync' ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 size-3.5" />}
                    {t('refresh')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAdAccountId(`act_${s.adAccountId}`);
                      setEditing(true);
                    }}
                  >
                    {t('change')}
                  </Button>
                  {confirmOff ? (
                    <Button size="sm" variant="destructive" disabled={busy !== null} onClick={() => void disconnect()}>
                      {busy === 'disconnect' && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                      {t('confirmDisconnect')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setConfirmOff(true)}>
                      {t('disconnect')}
                    </Button>
                  )}
                </div>
              )}
            </div>
            {s.lastError && (
              <p role="alert" className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {s.lastError}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
