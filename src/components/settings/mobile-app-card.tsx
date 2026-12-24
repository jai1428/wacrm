'use client';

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
      else toast.success('Notifications are on for this device.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await disablePush();
      toast.success('Notifications are off for this device.');
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    const res = await fetch('/api/push/test', { method: 'POST' });
    const body = (await res.json().catch(() => ({}))) as { error?: string; sent?: number };
    if (!res.ok) toast.error(body.error ?? "Couldn't send a test.");
    else toast.success(`Test sent to ${body.sent} device${body.sent === 1 ? '' : 's'}.`);
  }

  async function setMessages(d: Device, v: boolean) {
    setDevices((list) => list.map((x) => (x.id === d.id ? { ...x, new_messages: v } : x)));
    const { error } = await createClient().from('push_subscriptions').update({ new_messages: v }).eq('id', d.id);
    if (error) {
      toast.error("Couldn't change it.");
      load();
    }
  }

  async function remove(d: Device) {
    const { error } = await createClient().from('push_subscriptions').delete().eq('id', d.id);
    if (error) toast.error("Couldn't remove it.");
    else if (d.endpoint === thisEndpoint) await disablePush().catch(() => undefined);
    load();
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Smartphone className="size-4 text-primary" aria-hidden />
          Metawox app and notifications
        </CardTitle>
        <CardDescription>
          Install Metawox on your phone or computer like an app, and get a notification when a chat is assigned to you, someone mentions you, a
          follow-up is due, or a customer writes in your chats.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Install */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{standalone ? 'You are using the Metawox app' : 'Install the app'}</p>
            <p className="text-xs text-muted-foreground">
              {standalone
                ? 'Opened from your home screen. Notifications can be turned on below.'
                : ios
                  ? 'In Safari, tap Share, then "Add to Home Screen". Open Metawox from the new icon to turn on notifications.'
                  : installable
                    ? 'Adds Metawox to your home screen or dock, opening straight to your inbox.'
                    : 'In Chrome or Edge, open the browser menu and choose "Install Metawox" or "Add to Home screen".'}
            </p>
          </div>
          {!standalone && installable && (
            <Button size="sm" onClick={() => promptInstall()}>
              <Download className="size-3.5" aria-hidden />
              Install
            </Button>
          )}
          {!standalone && ios && <Share className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
        </div>

        {/* This device */}
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">Notifications on this device</p>
            <p className="text-xs text-muted-foreground">
              {support === 'needs-install'
                ? 'On iPhone and iPad, install the app first (see above), then turn notifications on from inside it.'
                : support === 'unsupported'
                  ? 'This browser cannot show notifications. Try Chrome, Edge, Firefox or Safari.'
                  : thisDevice
                    ? 'On. You will be notified even when Metawox is closed.'
                    : 'Off. Your browser will ask for permission.'}
            </p>
          </div>
          {support === 'supported' &&
            (thisDevice ? (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={test}>
                  <BellRing className="size-3.5" aria-hidden />
                  Send a test
                </Button>
                <Button size="sm" variant="ghost" onClick={turnOff} disabled={busy}>
                  Turn off
                </Button>
              </div>
            ) : (
              <Button size="sm" onClick={turnOn} disabled={busy}>
                {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                Turn on
              </Button>
            ))}
        </div>

        {/* All devices */}
        {devices.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Your devices</p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className={cn('truncate text-sm text-foreground')}>
                      {d.device_label ?? 'Device'}
                      {d.endpoint === thisEndpoint && <span className="ml-2 text-xs text-muted-foreground">(this one)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {d.last_success_at
                        ? `Last notified ${new Date(d.last_success_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                        : `Added ${new Date(d.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      New messages in my chats
                      <Switch checked={d.new_messages} onCheckedChange={(v) => setMessages(d, v)} aria-label={`New messages on ${d.device_label ?? 'device'}`} />
                    </label>
                    <Button variant="ghost" size="sm" className="size-8 p-0 text-muted-foreground hover:text-red-600" aria-label="Remove device" onClick={() => remove(d)}>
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
