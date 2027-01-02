'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { FlaskConical, Pencil, Plus, Trash2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import {
  AB_LABELS,
  AB_METRICS,
  AB_SHARES,
  AB_WAITS,
  MAX_VARIANTS,
  MIN_PER_VERSION,
  perVersion,
  type AbMetric,
} from '@/lib/broadcasts/ab-test';
import type { ExperimentVariant, VariableMapping } from '@/hooks/use-broadcast-sending';
import type { MessageTemplate } from '@/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Step3Personalize } from './step3-personalize';

export interface AbSettings {
  testShare: number;
  waitMinutes: number;
  metric: AbMetric;
  autoSend: boolean;
}

export const DEFAULT_AB_SETTINGS: AbSettings = { testShare: 20, waitMinutes: 240, metric: 'replies', autoSend: true };

export function AbTestSetup({
  enabled,
  onEnabledChange,
  settings,
  onSettingsChange,
  mainTemplate,
  extra,
  onExtraChange,
  reach,
  csvColumns,
  csvSample,
  disabled,
}: {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  settings: AbSettings;
  onSettingsChange: (s: AbSettings) => void;
  mainTemplate: MessageTemplate;
  /** Versions B, C and D. */
  extra: ExperimentVariant[];
  onExtraChange: (v: ExperimentVariant[]) => void;
  reach: number;
  csvColumns?: string[];
  csvSample?: Record<string, string>;
  disabled?: boolean;
}) {
  const t = useTranslations('AbTest');
  const locale = useLocale();
  const [editing, setEditing] = useState<number | null>(null);
  const versions = extra.length + 1;
  const each = perVersion(reach, settings.testShare, versions);
  const restCount = Math.max(reach - each * versions, 0);
  const num = new Intl.NumberFormat(locale);
  const set = (patch: Partial<AbSettings>) => onSettingsChange({ ...settings, ...patch });

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <FlaskConical className="mt-0.5 size-4 text-primary" aria-hidden />
          <div>
            <p className="text-sm font-medium text-foreground">{t('title')}</p>
            <p className="text-xs text-muted-foreground">{t('description')}</p>
          </div>
        </div>
        <Switch checked={enabled} onCheckedChange={onEnabledChange} disabled={disabled} aria-label={t('title')} />
      </div>

      {enabled ? (
        <div className="space-y-4">
          <ol className="space-y-2">
            <li className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
              <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">A</span>
              <span className="flex-1 truncate">{mainTemplate.name}</span>
              <span className="text-xs text-muted-foreground">{t('fromSteps')}</span>
            </li>
            {extra.map((v, i) => (
              <li key={i} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {AB_LABELS[i + 1]}
                </span>
                <span className="flex-1 truncate">{v.template.name}</span>
                <Button variant="ghost" size="icon" className="size-8" onClick={() => setEditing(i)} disabled={disabled} aria-label={t('edit', { label: AB_LABELS[i + 1] })}>
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  onClick={() => onExtraChange(extra.filter((_, j) => j !== i))}
                  disabled={disabled}
                  aria-label={t('remove', { label: AB_LABELS[i + 1] })}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </li>
            ))}
          </ol>
          {versions < MAX_VARIANTS ? (
            <Button variant="outline" size="sm" onClick={() => setEditing(extra.length)} disabled={disabled}>
              <Plus className="size-3.5" aria-hidden />
              {t('addVersion', { label: AB_LABELS[versions] })}
            </Button>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t('share')}</p>
              <div className="flex flex-wrap gap-1.5">
                {AB_SHARES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={disabled}
                    onClick={() => set({ testShare: s })}
                    aria-pressed={settings.testShare === s}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      settings.testShare === s ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    {s}%
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t('wait')}</p>
              <Select value={String(settings.waitMinutes)} onValueChange={(v) => set({ waitMinutes: Number(v) })} disabled={disabled}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AB_WAITS.map((w) => (
                    <SelectItem key={w} value={String(w)}>
                      {t('hours', { count: w / 60 })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t('metric')}</p>
              <Select value={settings.metric} onValueChange={(v) => set({ metric: v as AbMetric })} disabled={disabled}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AB_METRICS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {t(`metrics.${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t('then')}</p>
              <Select value={settings.autoSend ? 'auto' : 'ask'} onValueChange={(v) => set({ autoSend: v === 'auto' })} disabled={disabled}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t('auto')}</SelectItem>
                  <SelectItem value="ask">{t('ask')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {versions >= 2 ? (
            <p className="text-xs text-muted-foreground">
              {t('split', { each: num.format(each), versions, rest: num.format(restCount) })}
            </p>
          ) : null}
          {versions < 2 ? <p className="text-xs text-status-serious">{t('needTwo')}</p> : null}
          {versions >= 2 && each < MIN_PER_VERSION ? (
            <p className="text-xs text-status-serious">{t('small', { min: MIN_PER_VERSION })}</p>
          ) : null}
        </div>
      ) : null}

      <VersionDialog
        key={editing ?? 'closed'}
        open={editing !== null}
        label={editing !== null ? AB_LABELS[editing + 1] : 'B'}
        initial={editing !== null ? extra[editing] ?? null : null}
        csvColumns={csvColumns}
        csvSample={csvSample}
        onCancel={() => setEditing(null)}
        onSave={(v) => {
          if (editing === null) return;
          const next = [...extra];
          next[editing] = v;
          onExtraChange(next);
          setEditing(null);
        }}
      />
    </div>
  );
}

function VersionDialog({
  open,
  label,
  initial,
  csvColumns,
  csvSample,
  onCancel,
  onSave,
}: {
  open: boolean;
  label: string;
  initial: ExperimentVariant | null;
  csvColumns?: string[];
  csvSample?: Record<string, string>;
  onCancel: () => void;
  onSave: (v: ExperimentVariant) => void;
}) {
  const t = useTranslations('AbTest');
  const [templates, setTemplates] = useState<MessageTemplate[] | null>(null);
  const [template, setTemplate] = useState<MessageTemplate | null>(initial?.template ?? null);
  const [variables, setVariables] = useState<Record<string, VariableMapping>>(initial?.variables ?? {});
  const [media, setMedia] = useState(initial?.headerMediaUrl ?? '');
  const [step, setStep] = useState<'pick' | 'personalize'>(initial ? 'personalize' : 'pick');

  useEffect(() => {
    if (!open || templates !== null) return;
    createClient()
      .from('message_templates')
      .select('*')
      .eq('status', 'APPROVED')
      .order('created_at', { ascending: false })
      .then(({ data }) => setTemplates((data as MessageTemplate[] | null) ?? []));
  }, [open, templates]);

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onCancel() : undefined)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('versionTitle', { label })}</DialogTitle>
          <DialogDescription>{t('versionDescription')}</DialogDescription>
        </DialogHeader>
        {step === 'pick' ? (
          <div className="space-y-2">
            {templates === null ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('loading')}</p>
            ) : templates.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('noTemplates')}</p>
            ) : (
              <ul className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                {templates.map((tp) => (
                  <li key={tp.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplate(tp);
                        setVariables({});
                        setMedia('');
                        setStep('personalize');
                      }}
                      className="w-full rounded-lg border border-border p-3 text-left text-sm hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="block font-medium">{tp.name}</span>
                      <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">{tp.body_text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : template ? (
          <Step3Personalize
            template={template}
            variables={variables}
            onUpdate={setVariables}
            csvColumns={csvColumns}
            csvSample={csvSample}
            headerMediaUrl={media}
            onHeaderMediaUrlChange={setMedia}
            onBack={() => setStep('pick')}
            onNext={() => onSave({ template, variables, headerMediaUrl: media })}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
