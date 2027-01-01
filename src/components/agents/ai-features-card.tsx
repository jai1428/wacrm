'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Loader2, MessageCircleReply, NotebookText, PieChart, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';

interface Features {
  insights_enabled: boolean;
  intent_capture_enabled: boolean;
  auto_brief: boolean;
  follow_up_enabled: boolean;
  follow_up_after_hours: number;
  follow_up_start_hour: number;
  follow_up_end_hour: number;
}

const DEFAULTS: Features = {
  insights_enabled: false,
  intent_capture_enabled: false,
  auto_brief: false,
  follow_up_enabled: false,
  follow_up_after_hours: 4,
  follow_up_start_hour: 9,
  follow_up_end_hour: 20,
};


/** Owners and admins switch AI Insights and AI follow-up on or off. */
export function AiFeaturesCard() {
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const t = useTranslations('AiFeatures');
  const ti = useTranslations('Intent');
  const ta = useTranslations('AiAssist');
  const format = useFormatter();
  const hourLabel = (h: number) => format.dateTime(new Date(2020, 0, 1, h % 24), { hour: 'numeric' });
  const [features, setFeatures] = useState<Features | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    createClient()
      .from('ai_features')
      .select('insights_enabled, intent_capture_enabled, auto_brief, follow_up_enabled, follow_up_after_hours, follow_up_start_hour, follow_up_end_hour')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => setFeatures({ ...DEFAULTS, ...((data as Partial<Features> | null) ?? {}) }));
    fetch('/api/ai/config')
      .then((r) => r.json())
      .then((d) => setAiReady(Boolean(d?.configured)))
      .catch(() => setAiReady(false));
  }, [accountId]);

  async function save(patch: Partial<Features>) {
    if (!accountId || !features) return;
    const next = { ...features, ...patch };
    if (next.follow_up_end_hour <= next.follow_up_start_hour) {
      toast.error(t('badHours'));
      return;
    }
    setFeatures(next);
    setSaving(true);
    const { error } = await createClient()
      .from('ai_features')
      .upsert({ account_id: accountId, ...next, updated_at: new Date().toISOString() }, { onConflict: 'account_id' });
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      setFeatures(features);
    }
  }

  const selectCls = 'h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60';
  const locked = !isAdmin || saving;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground">{t('title')}</CardTitle>
        <CardDescription className="text-muted-foreground">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {aiReady === false && isAdmin && (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            {t('setupFirst')}
          </p>
        )}
        {!isAdmin && <p className="text-xs text-muted-foreground">{t('adminsOnly')}</p>}
        {features === null ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <PieChart className="size-4 text-primary" aria-hidden />
                  {t('insights')}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('insightsHint')}</p>
              </div>
              <Switch
                checked={features.insights_enabled}
                onCheckedChange={(v) => save({ insights_enabled: v })}
                disabled={locked}
                aria-label={t('insights')}
              />
            </div>

            <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Sparkles className="size-4 text-primary" aria-hidden />
                  {ti('switchTitle')}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {ti('switchHint')}{' '}
                  <Link href="/inbox/comments" className="underline underline-offset-2">
                    {ti('switchLink')}
                  </Link>
                </p>
              </div>
              <Switch
                checked={features.intent_capture_enabled}
                onCheckedChange={(v) => save({ intent_capture_enabled: v })}
                disabled={locked}
                aria-label={ti('switchTitle')}
              />
            </div>

            <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <NotebookText className="size-4 text-primary" aria-hidden />
                  {ta('autoTitle')}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{ta('autoHint')}</p>
              </div>
              <Switch
                checked={features.auto_brief}
                onCheckedChange={(v) => save({ auto_brief: v })}
                disabled={locked}
                aria-label={ta('autoTitle')}
              />
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <MessageCircleReply className="size-4 text-primary" aria-hidden />
                    {t('followUp')}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t('followUpHint')}</p>
                </div>
                <Switch
                  checked={features.follow_up_enabled}
                  onCheckedChange={(v) => save({ follow_up_enabled: v })}
                  disabled={locked}
                  aria-label={t('followUp')}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <label className="flex items-center gap-1.5">
                  {t('wait')}
                  <select
                    value={features.follow_up_after_hours}
                    onChange={(e) => save({ follow_up_after_hours: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {[1, 2, 3, 4, 6, 8, 12, 16, 20].map((h) => (
                      <option key={h} value={h}>
                        {t('hours', { count: h })}
                      </option>
                    ))}
                  </select>
                  {t('afterReply')}
                </label>
                <label className="flex items-center gap-1.5">
                  {t('between')}
                  <select
                    value={features.follow_up_start_hour}
                    onChange={(e) => save({ follow_up_start_hour: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  {t('and')}
                  <select
                    value={features.follow_up_end_hour}
                    onChange={(e) => save({ follow_up_end_hour: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  {t('indiaTime')}
                </label>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
