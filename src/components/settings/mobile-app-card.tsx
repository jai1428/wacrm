'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing, Download, Loader2, Share, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import {
  canPromptInstall,
  currentSubscription,
  disablePush,
  enablePush,
  isIos,
  isStandalone,
  onInstallChange,
  promptInstall,
  pushSupport,
} from '@/lib/push/client';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Device {
  id: string;
  endpoint: string;
  device_label: string | null;
  new_messages: boolean;
  last_success_at: string | null;
  created_at: string;
}

const noop = () => () => {};

/** Install Metawox as an app and turn on push alerts per device (roadmap #40). */
export function MobileAppCard({ className }: { className?: string }) {
  const { user } = useAuth();
  const installable = useSyncExternalStore(onInstallChange, canPromptInstall, () => false);
  const standalone = useSyncExternalStore(noop, isStandalone, () => false);
  const ios = useSyncExternalStore(noop, isIos, () => false);
  const support = useSyncExternalStore(noop, pushSupport, () => 'unsupported' as const);
  const t = useTranslations('MobileApp');
  const format = useFormatter();
  const [devices, setDevices] = useState<Device[]>([]);
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const [{ data }, sub] = await Promise.all([
      createClient()
        .from('push_subscriptions')
        .select('id, endpoint, device_label, new_messages, last_success_at, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      support === 'supported' ? currentSubscription().catch(() => null) : Promise.resolve(null),
    ]);
    setDevices((data ?? []) as Device[]);
    setThisEndpoint(sub?.endpoint ?? null);
  }, [user, support]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const thisDevice = devices.find((d) => d.endpoint === thisEndpoint) ?? null;

  async function turnOn() {
    setBusy(true);
    try {
      const problem = await enablePush();
      if (problem) toast.error(problem);
      else toast.success(t('on'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await disablePush();
      toast.success(t('off'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    const res = await fetch('/api/push/test', { method: 'POST' });
    const body = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
    if (!res.ok) toast.error(body.error ?? t('testFailed'));
    else toast.success(t('testSent', { count: body.sent ?? 0 }));
  }

  async function setMessages(d: Device, v: boolean) {
    setDevices((list) => list.map((x) => (x.id === d.id ? { ...x, new_messages: v } : x)));
    const { error } = await createClient().from('push_subscriptions').update({ new_messages: v }).eq('id', d.id);
    if (error) {
      toast.error(t('changeFailed'));
      load();
    }
  }

  async function remove(d: Device) {
    const { error } = await createClient().from('push_subscriptions').delete().eq('id', d.id);
    if (error) toast.error(t('removeFailed'));
    else if (d.endpoint === thisEndpoint) await disablePush().catch(() => undefined);
    load();
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Smartphone className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Install */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{standalone ? t('usingApp') : t('install')}</p>
            <p className="text-xs text-muted-foreground">
              {standalone
                ? t('standaloneHint')
                : ios
                  ? t('iosHint')
                  : installable
                    ? t('installableHint')
                    : t('browserHint')}
            </p>
          </div>
          {!standalone && installable && (
            <Button size="sm" onClick={() => promptInstall()}>
              <Download className="size-3.5" aria-hidden />
              {t('installButton')}
            </Button>
          )}
          {!standalone && ios && <Share className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
        </div>

        {/* This device */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{t('thisDevice')}</p>
            <p className="text-xs text-muted-foreground">
              {support === 'needs-install'
                ? t('needsInstall')
                : support === 'unsupported'
                  ? t('unsupported')
                  : thisDevice
                    ? t('isOn')
                    : t('isOff')}
            </p>
          </div>
          {support === 'supported' &&
            (thisDevice ? (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={test}>
                  <BellRing className="size-3.5" aria-hidden />
                  {t('test')}
                </Button>
                <Button size="sm" variant="ghost" onClick={turnOff} disabled={busy}>
                  {t('turnOff')}
                </Button>
              </div>
            ) : (
              <Button size="sm" onClick={turnOn} disabled={busy}>
                {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                {t('turnOn')}
              </Button>
            ))}
        </div>

        {/* All devices */}
        {devices.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">{t('devices')}</p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className={cn('truncate text-sm text-foreground')}>
                      {d.device_label ?? t('device')}
                      {d.endpoint === thisEndpoint && <span className="ml-2 text-xs text-muted-foreground">{t('thisOne')}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {d.last_success_at
                        ? t('lastNotified', { date: format.dateTime(new Date(d.last_success_at), { dateStyle: 'medium', timeStyle: 'short' }) })
                        : t('added', { date: format.dateTime(new Date(d.created_at), { dateStyle: 'medium' }) })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      {t('newMessages')}
                      <Switch checked={d.new_messages} onCheckedChange={(v) => setMessages(d, v)} aria-label={t('newMessagesOn', { device: d.device_label ?? t('device') })} />
                    </label>
                    <Button variant="ghost" size="sm" className="size-8 p-0 text-muted-foreground hover:text-red-600" aria-label={t('removeDevice')} onClick={() => remove(d)}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
