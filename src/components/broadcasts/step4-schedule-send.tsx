'use client';

import { useEffect, useState } from 'react';
import { countAudience, type AudienceConfig } from '@/lib/broadcast-audience';
import { phoneCountryOptions } from '@/lib/contacts/phone-country';
import { createClient } from '@/lib/supabase/client';
import { MessageTemplate } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ArrowLeft, CalendarClock, Send, Loader2, Users, Save } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { CostEstimate } from './cost-estimate';
import { SendingLimit } from './sending-limit';
import { BroadcastTimeHint } from '@/components/templates/send-time-insights';
import { ScheduleChoice, parseLocalInput, type SendWhen } from './schedule-choice';
import { scheduleProblem } from '@/lib/broadcasts/schedule';

interface Step4Props {
  name: string;
  onNameChange: (name: string) => void;
  template: MessageTemplate;
  audience: AudienceConfig;
  /** `scheduledAt` (ISO) schedules it; without it the broadcast starts now. */
  onSend: (scheduledAt?: string) => void;
  /** A/B test setup (roadmap #77), owned by the page. */
  abTest?: React.ReactNode;
  /** True when an A/B test with at least two versions will be started instead. */
  abActive?: boolean;
  /** The A/B test is switched on but has only one version. */
  abBlocked?: boolean;
  onSaveDraft?: () => void;
  onBack: () => void;
  isProcessing: boolean;
  progress: number;
}

export function Step4ScheduleSend({
  name,
  onNameChange,
  template,
  audience,
  onSend,
  onSaveDraft,
  onBack,
  isProcessing,
  progress,
  abTest,
  abActive = false,
  abBlocked = false,
}: Step4Props) {
  const tab = useTranslations('AbTest');
  const t = useTranslations('Broadcasts.wizard');
  const locale = useLocale();
  const [showConfirm, setShowConfirm] = useState(false);
  const ts = useTranslations('BroadcastSchedule');
  const [when, setWhen] = useState<SendWhen>('now');
  const [laterValue, setLaterValue] = useState('');
  const laterDate = when === 'later' ? parseLocalInput(laterValue) : null;
  const scheduleBlocked = when === 'later' && scheduleProblem(laterDate) !== null;
  const whenLabel = laterDate
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(laterDate)
    : '';
  const [estimatedReach, setEstimatedReach] = useState<number>(0);
  const [loadingReach, setLoadingReach] = useState(true);

  useEffect(() => {
    async function calculateReach() {
      setLoadingReach(true);
      try {
        setEstimatedReach((await countAudience(createClient(), audience)) ?? 0);
      } catch {
        setEstimatedReach(0);
      } finally {
        setLoadingReach(false);
      }
    }

    calculateReach();
  }, [audience]);

  const audienceLabel =
    audience.type === 'segment'
      ? `Saved segment: ${audience.segmentName ?? ''}`
      : audience.type === 'all'
      ? t('scheduleSend.audienceAll')
      : audience.type === 'tags'
        ? t('scheduleSend.audienceTags')
        : audience.type === 'csv'
          ? t('scheduleSend.audienceCsv')
          : t('scheduleSend.audienceField');

  const countryLabel = audience.countryCode
    ? phoneCountryOptions(locale).find(
        (option) => option.callingCode === audience.countryCode,
      )?.label
    : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{t('scheduleSend.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('scheduleSend.subtitle')}
        </p>
      </div>

      {/* Broadcast Name */}
      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground">{t('scheduleSend.broadcastName')}</label>
        <Input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t('scheduleSend.broadcastNamePlaceholder')}
          className="border-border bg-muted text-foreground placeholder:text-muted-foreground"
        />
      </div>

      {/* Summary Card */}
      <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
        <p className="text-sm font-medium text-foreground">{t('scheduleSend.summary')}</p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.template')}</p>
            <p className="text-foreground">{template.name}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.audience')}</p>
            <p className="text-foreground">{audienceLabel}</p>
            {countryLabel && (
              <p className="text-xs text-muted-foreground">{countryLabel}</p>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.estimatedReach')}</p>
            <div className="flex items-center gap-1.5">
              {loadingReach ? (
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
              ) : (
                <>
                  <Users className="h-3.5 w-3.5 text-primary" />
                  <p className="font-medium text-foreground">{estimatedReach.toLocaleString()}</p>
                </>
              )}
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t('scheduleSend.language')}</p>
            <p className="text-foreground">{template.language ?? 'en_US'}</p>
          </div>
        </div>
        <CostEstimate
          category={template.category}
          dial={audience.countryCode}
          recipients={loadingReach ? null : estimatedReach}
        />
        <SendingLimit recipients={loadingReach ? null : estimatedReach} />
        <BroadcastTimeHint />
      </div>

      {abTest}

      <ScheduleChoice
        when={when}
        onWhenChange={setWhen}
        value={laterValue}
        onValueChange={setLaterValue}
        disabled={isProcessing}
      />

      {/* Processing overlay */}
      {isProcessing && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <p className="text-sm font-medium text-foreground">{t('scheduleSend.sending')}</p>
            </div>
            <span className="text-xs font-medium text-primary">{progress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted">
            <div
              className="h-1.5 rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button
          variant="outline"
          onClick={onBack}
          disabled={isProcessing}
          className="border-border text-muted-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('back')}
        </Button>

        <div className="flex items-center gap-2">
          {onSaveDraft && (
            <Button
              variant="outline"
              onClick={onSaveDraft}
              disabled={!name.trim() || isProcessing}
              className="border-border text-muted-foreground hover:bg-muted disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {t('scheduleSend.saveDraft')}
            </Button>
          )}

          <Dialog open={showConfirm} onOpenChange={setShowConfirm}>
          <DialogTrigger
            render={
              <Button
                disabled={!name.trim() || isProcessing || scheduleBlocked || abBlocked}
                className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              />
            }
          >
            {when === 'later' ? <CalendarClock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {abActive ? tab('start') : when === 'later' ? ts('schedule') : t('scheduleSend.sendNow')}
          </DialogTrigger>
          <DialogContent className="border-border bg-popover sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {abActive ? tab('confirmTitle') : when === 'later' ? ts('confirmTitle') : t('scheduleSend.confirmTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {abActive
                  ? tab('confirmDesc', { count: estimatedReach, when: when === 'later' ? whenLabel : tab('now') })
                  : when === 'later'
                  ? ts.rich('confirmDesc', {
                      count: estimatedReach,
                      template: template.name,
                      when: whenLabel,
                      b: (chunks) => <span className="font-medium text-popover-foreground">{chunks}</span>,
                    })
                  : t.rich('scheduleSend.confirmDesc', {
                      count: estimatedReach,
                      template: template.name,
                      b: (chunks) => (
                        <span className="font-medium text-popover-foreground">{chunks}</span>
                      ),
                    })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setShowConfirm(false)}
                className="border-border text-muted-foreground"
              >
                {t('cancel')}
              </Button>
              <Button
                onClick={() => {
                  setShowConfirm(false);
                  onSend(when === 'later' && laterDate ? laterDate.toISOString() : undefined);
                }}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {when === 'later' ? <CalendarClock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                {abActive ? tab('start') : when === 'later' ? ts('schedule') : t('scheduleSend.sendNow')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        </div>
      </div>
    </div>
  );
}
