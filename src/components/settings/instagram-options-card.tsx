'use client';

// Settings → Instagram: what answers Instagram DMs (roadmap #35, phase 2).
// The AI agent and Flows/automations each have their own switch.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

interface Options {
  aiReplies: boolean;
  automations: boolean;
}

export function InstagramOptionsCard() {
  const t = useTranslations('InstagramSettings');
  const [options, setOptions] = useState<Options | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/instagram/options').catch(() => null);
    if (res?.ok) setOptions((await res.json()) as Options);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  async function change(patch: Partial<Options>) {
    if (!options) return;
    const before = options;
    setOptions({ ...options, ...patch });
    setSaving(true);
    const res = await fetch('/api/instagram/options', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      setOptions(before);
      toast.error(t('errors.generic'));
      return;
    }
    setOptions((await res.json()) as Options);
    toast.success(t('optionsSaved'));
  }

  if (!options) return null;

  return (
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
            checked={options.aiReplies}
            disabled={saving}
            onCheckedChange={(v) => void change({ aiReplies: v })}
            aria-label={t('aiTitle')}
          />
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 text-sm">
            <p className="font-medium text-foreground">{t('autoTitle')}</p>
            <p className="text-xs text-muted-foreground">{t('autoHelp')}</p>
          </div>
          <Switch
            checked={options.automations}
            disabled={saving}
            onCheckedChange={(v) => void change({ automations: v })}
            aria-label={t('autoTitle')}
          />
        </div>
      </CardContent>
    </Card>
  );
}
