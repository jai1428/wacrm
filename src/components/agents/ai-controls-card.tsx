'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Gauge, Loader2, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { CAPPABLE_FEATURES, PERSON_FEATURES, type FeatureAccess } from '@/lib/ai/controls';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/dashboard/skeleton';
import { formatCompactNumber } from '@/lib/currency';
import { aiFeatureLabel, toCredits } from './ai-labels';

interface ControlsResponse {
  controls: {
    featureAccess: Record<string, FeatureAccess>;
    monthlyCapCredits: number | null;
    featureCaps: Record<string, number>;
    personDailyCapCredits: number | null;
    atCap: 'stop' | 'alert';
    platformBlocked: boolean;
    platformCapCredits: number | null;
    platformNote: string | null;
  };
  month: { tokens: number; byFeature: Record<string, number> };
  tokensPerCredit: number;
}

const toNumberText = (n: number | null | undefined) => (n ? String(n) : '');
const fromText = (s: string): number | null => {
  const n = Number(s.replace(/[, ]/g, ''));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : null;
};

/**
 * Owners and admins choose who can use each AI tool and how much AI the
 * workspace may use (roadmap #80). Platform limits are shown, not edited.
 */
export function AiControlsCard() {
  const t = useTranslations('AiControls');
  const { accountId, accountRole, profileLoading } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;

  const [data, setData] = useState<ControlsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [access, setAccess] = useState<Record<string, FeatureAccess>>({});
  const [monthly, setMonthly] = useState('');
  const [caps, setCaps] = useState<Record<string, string>>({});
  const [daily, setDaily] = useState('');
  const [atCap, setAtCap] = useState<'stop' | 'alert'>('stop');

  const apply = useCallback((d: ControlsResponse) => {
    setData(d);
    setAccess(d.controls.featureAccess);
    setMonthly(toNumberText(d.controls.monthlyCapCredits));
    setCaps(Object.fromEntries(Object.entries(d.controls.featureCaps).map(([k, v]) => [k, String(v)])));
    setDaily(toNumberText(d.controls.personDailyCapCredits));
    setAtCap(d.controls.atCap);
  }, []);

  useEffect(() => {
    if (!canEdit || !accountId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/controls', { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (!cancelled && res.ok && json?.controls) apply(json as ControlsResponse);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canEdit, accountId, apply]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/ai/controls', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          featureAccess: access,
          monthlyCapCredits: fromText(monthly),
          featureCaps: Object.fromEntries(
            Object.entries(caps)
              .map(([k, v]) => [k, fromText(v)])
              .filter(([, v]) => v),
          ),
          personDailyCapCredits: fromText(daily),
          atCap,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.controls) {
        toast.error(json?.error ?? t('controls.saveFailed'));
        return;
      }
      if (data) apply({ ...data, controls: json.controls });
      toast.success(t('controls.saved'));
    } catch {
      toast.error(t('controls.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  if (profileLoading || !canEdit) return null;

  const perCredit = data?.tokensPerCredit ?? 1000;
  const credits = (tokens: number) => formatCompactNumber(Math.round(toCredits(tokens, perCredit) * 10) / 10);
  const usedCredits = toCredits(data?.month.tokens ?? 0, perCredit);
  const cap = [data?.controls.monthlyCapCredits, data?.controls.platformCapCredits].filter((n): n is number => Boolean(n));
  const tightest = cap.length ? Math.min(...cap) : null;
  const pct = tightest ? Math.min(100, Math.round((usedCredits / tightest) * 100)) : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Gauge className="h-4 w-4 text-primary" /> {t('controls.title')}
        </CardTitle>
        <CardDescription>{t('controls.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loading || !data ? (
          <Skeleton className="h-[260px] w-full" />
        ) : (
          <>
            {(data.controls.platformBlocked || data.controls.platformCapCredits) && (
              <div className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
                <ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="space-y-1">
                  {data.controls.platformBlocked && <p>{t('controls.platformBlocked')}</p>}
                  {data.controls.platformCapCredits && (
                    <p>{t('controls.platformCap', { cap: data.controls.platformCapCredits.toLocaleString() })}</p>
                  )}
                  {data.controls.platformNote && <p>{t('controls.platformNote', { note: data.controls.platformNote })}</p>}
                </div>
              </div>
            )}

            <div>
              <p className="text-sm font-medium text-foreground">{t('controls.thisMonth')}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {tightest
                  ? t('controls.monthUse', { used: credits(data.month.tokens), cap: tightest.toLocaleString() })
                  : t('controls.noCap', { used: credits(data.month.tokens) })}
              </p>
              {tightest && (
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div
                    className={`h-full rounded-full ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-primary'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>

            <section className="space-y-3">
              <div>
                <p className="text-sm font-medium text-foreground">{t('controls.access')}</p>
                <p className="text-xs text-muted-foreground">{t('controls.accessHint')}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {PERSON_FEATURES.map((f) => (
                  <div key={f} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
                    <Label htmlFor={`access-${f}`} className="text-sm font-normal">
                      {aiFeatureLabel(t, f)}
                    </Label>
                    <Select value={access[f] ?? 'everyone'} onValueChange={(v) => setAccess((a) => ({ ...a, [f]: v as FeatureAccess }))}>
                      <SelectTrigger id={`access-${f}`} className="w-48">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="everyone">{f === 'help' ? t('controls.everyoneHelp') : t('controls.everyone')}</SelectItem>
                        <SelectItem value="admins">{t('controls.admins')}</SelectItem>
                        <SelectItem value="off">{t('controls.off')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </section>

            <section className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ai-monthly">{t('controls.monthlyCap')}</Label>
                <Input
                  id="ai-monthly"
                  inputMode="numeric"
                  placeholder={t('controls.noLimit')}
                  value={monthly}
                  onChange={(e) => setMonthly(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t('controls.creditNote')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-daily">{t('controls.personCap')}</Label>
                <Input
                  id="ai-daily"
                  inputMode="numeric"
                  placeholder={t('controls.noLimit')}
                  value={daily}
                  onChange={(e) => setDaily(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t('controls.personCapHint')}</p>
              </div>
            </section>

            <section className="space-y-3">
              <p className="text-sm font-medium text-foreground">{t('controls.featureCaps')}</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CAPPABLE_FEATURES.map((f) => (
                  <div key={f} className="space-y-1">
                    <Label htmlFor={`cap-${f}`} className="text-xs font-normal text-muted-foreground">
                      {aiFeatureLabel(t, f)} · {t('controls.featureUsed', { used: credits(data.month.byFeature[f] ?? 0) })}
                    </Label>
                    <Input
                      id={`cap-${f}`}
                      inputMode="numeric"
                      placeholder={t('controls.noLimit')}
                      value={caps[f] ?? ''}
                      onChange={(e) => setCaps((c) => ({ ...c, [f]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-1.5">
              <Label htmlFor="ai-atcap">{t('controls.atCap')}</Label>
              <Select value={atCap} onValueChange={(v) => setAtCap(v as 'stop' | 'alert')}>
                <SelectTrigger id="ai-atcap" className="w-full sm:w-96">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stop">{t('controls.stop')}</SelectItem>
                  <SelectItem value="alert">{t('controls.alert')}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t('controls.alertsNote')}</p>
            </section>

            <div className="flex justify-end">
              <Button onClick={save} disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('controls.save')}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
