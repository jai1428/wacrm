'use client';

// Settings → WhatsApp → Calling (roadmap #33). The settings live on the
// WhatsApp number at Meta; this card reads and writes them.

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, PhoneCall } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;
const ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Kathmandu', 'Asia/Dhaka', 'Europe/London', 'America/New_York'];

interface Settings {
  enabled: boolean;
  showCallButton: boolean;
  askAfterCalls: boolean;
  hours: { enabled: boolean; timezone: string; days: { day: string; open: string; close: string }[] };
}

type DayRow = { on: boolean; open: string; close: string };

const toInput = (hhmm: string) => `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`;
const fromInput = (v: string) => v.replace(':', '');

function rowsFrom(s: Settings): Record<string, DayRow> {
  const rows: Record<string, DayRow> = {};
  for (const d of WEEK) {
    const found = s.hours.days.find((x) => x.day === d);
    rows[d] = found
      ? { on: true, open: toInput(found.open), close: toInput(found.close) }
      : { on: s.hours.days.length === 0 && d !== 'SUNDAY', open: '09:00', close: '18:00' };
  }
  return rows;
}

export function CallingSettingsCard() {
  const t = useTranslations('Calls');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [days, setDays] = useState<Record<string, DayRow>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/calls/settings').catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { settings?: Settings; error?: string; message?: string };
    if (res?.status === 403) {
      setProblem(t('settingsAdminsOnly'));
      return;
    }
    if (!res?.ok || !body.settings) {
      setProblem(body?.error === 'not_connected' ? t('settingsNotConnected') : (body?.message ?? t('error')));
      return;
    }
    setSettings(body.settings);
    setDays(rowsFrom(body.settings));
  }, [t]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function save() {
    if (!settings) return;
    const next: Settings = {
      ...settings,
      hours: {
        ...settings.hours,
        days: WEEK.filter((d) => days[d]?.on).map((d) => ({ day: d, open: fromInput(days[d].open), close: fromInput(days[d].close) })),
      },
    };
    if (next.hours.enabled && next.hours.days.some((d) => d.open >= d.close)) {
      toast.error(t('hoursInvalid'));
      return;
    }
    setSaving(true);
    const res = await fetch('/api/calls/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    }).catch(() => null);
    setSaving(false);
    const body = (await res?.json().catch(() => ({}))) as { settings?: Settings; error?: string; message?: string };
    if (!res?.ok) {
      toast.error(body?.error === 'no_hours' ? t('hoursInvalid') : (body?.message ?? t('error')));
      return;
    }
    if (body.settings) {
      setSettings(body.settings);
      setDays(rowsFrom(body.settings));
    }
    toast.success(t('settingsSaved'));
  }

  const set = (patch: Partial<Settings>) => setSettings((s) => (s ? { ...s, ...patch } : s));

  return (
    <Card id="calling" className="mt-5 scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PhoneCall className="h-4 w-4 text-primary" /> {t('settingsTitle')}
        </CardTitle>
        <CardDescription>{t('settingsDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {problem ? (
          <p className="text-sm text-muted-foreground">{problem}</p>
        ) : !settings ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
          </div>
        ) : (
          <>
            {[
              { key: 'enabled' as const, title: t('enableTitle'), help: t('enableHelp') },
              { key: 'showCallButton' as const, title: t('buttonTitle'), help: t('buttonHelp') },
              { key: 'askAfterCalls' as const, title: t('callbackTitle'), help: t('callbackHelp') },
            ].map((row) => (
              <div key={row.key} className="flex items-start justify-between gap-4">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-foreground">{row.title}</p>
                  <p className="text-xs text-muted-foreground">{row.help}</p>
                </div>
                <Switch checked={settings[row.key]} onCheckedChange={(v) => set({ [row.key]: v })} aria-label={row.title} />
              </div>
            ))}

            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-foreground">{t('hoursTitle')}</p>
                  <p className="text-xs text-muted-foreground">{t('hoursHelp')}</p>
                </div>
                <Switch
                  checked={settings.hours.enabled}
                  onCheckedChange={(v) => set({ hours: { ...settings.hours, enabled: v } })}
                  aria-label={t('hoursTitle')}
                />
              </div>
              {settings.hours.enabled && (
                <>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="call-tz" className="shrink-0 text-xs">{t('timezone')}</Label>
                    <select
                      id="call-tz"
                      value={settings.hours.timezone}
                      onChange={(e) => set({ hours: { ...settings.hours, timezone: e.target.value } })}
                      className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                    >
                      {[...new Set([settings.hours.timezone, ...ZONES])].map((z) => (
                        <option key={z} value={z}>{z}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    {WEEK.map((d) => (
                      <div key={d} className="flex flex-wrap items-center gap-2 text-sm">
                        <label className="flex w-32 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={days[d]?.on ?? false}
                            onChange={(e) => setDays((x) => ({ ...x, [d]: { ...x[d], on: e.target.checked } }))}
                            className="h-4 w-4 accent-primary"
                          />
                          {t(`day.${d}`)}
                        </label>
                        {days[d]?.on ? (
                          <>
                            <Input type="time" value={days[d].open} onChange={(e) => setDays((x) => ({ ...x, [d]: { ...x[d], open: e.target.value } }))} className="h-8 w-28" aria-label={t('opens')} />
                            <span className="text-muted-foreground">–</span>
                            <Input type="time" value={days[d].close} onChange={(e) => setDays((x) => ({ ...x, [d]: { ...x[d], close: e.target.value } }))} className="h-8 w-28" aria-label={t('closes')} />
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">{t('closed')}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>{t('noteWebhook')}</li>
              <li>{t('notePricing')}</li>
              <li>{t('noteBrowser')}</li>
            </ul>

            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('saveSettings')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
