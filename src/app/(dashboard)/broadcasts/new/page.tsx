'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import { MessageTemplate } from '@/types';
import { Step1ChooseTemplate } from '@/components/broadcasts/step1-choose-template';
import { Step2SelectAudience } from '@/components/broadcasts/step2-select-audience';
import { Step3Personalize } from '@/components/broadcasts/step3-personalize';
import { Step4ScheduleSend } from '@/components/broadcasts/step4-schedule-send';
import { AbTestSetup, DEFAULT_AB_SETTINGS, type AbSettings } from '@/components/broadcasts/ab-test-setup';
import type { ExperimentVariant } from '@/hooks/use-broadcast-sending';
import { countAudience } from '@/lib/broadcast-audience';
import { useBroadcastSending } from '@/hooks/use-broadcast-sending';
import type { AudienceConfig } from '@/lib/broadcast-audience';
import { Check, Target } from 'lucide-react';
import { RETARGET_STORAGE_KEY, type RetargetHandoff } from '@/lib/broadcast-results';
import { useTranslations } from 'next-intl';

const steps = [
  { label: 'template', key: 'template' },
  { label: 'audience', key: 'audience' },
  { label: 'personalize', key: 'personalize' },
  { label: 'send', key: 'send' },
] as const;

export default function NewBroadcastPage() {
  const router = useRouter();
  const t = useTranslations('Broadcasts.new');
  const tSafety = useTranslations('BroadcastSafety');
  const tSchedule = useTranslations('BroadcastSchedule');
  const { accountId } = useAuth();
  const { createAndSendBroadcast, createAndSendExperiment, isProcessing, progress } = useBroadcastSending();
  const tAb = useTranslations('AbTest');


  const [currentStep, setCurrentStep] = useState(0);
  const [template, setTemplate] = useState<MessageTemplate | null>(null);
  const [audience, setAudience] = useState<AudienceConfig>({ type: 'all' });
  const [variables, setVariables] = useState<
    Record<string, { type: 'static' | 'field' | 'custom_field' | 'csv_column'; value: string }>
  >({});
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');
  const [name, setName] = useState('');
  const [retargetNote, setRetargetNote] = useState<string | null>(null);
  const [abEnabled, setAbEnabled] = useState(false);
  const [abSettings, setAbSettings] = useState<AbSettings>(DEFAULT_AB_SETTINGS);
  const [abExtra, setAbExtra] = useState<ExperimentVariant[]>([]);
  const [reach, setReach] = useState(0);
  const abActive = abEnabled && abExtra.length >= 1;

  // Audience size for the A/B split, once the last step is open.
  useEffect(() => {
    if (currentStep !== 3) return;
    let cancelled = false;
    countAudience(createClient(), audience)
      .then((n) => {
        if (!cancelled) setReach(n ?? 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentStep, audience]);

  // A "Retarget" button on a broadcast's results hands over a group of
  // phone numbers; start the wizard with them as the audience.
  useEffect(() => {
    if (!window.location.search.includes('retarget=1')) return;
    let handoff: RetargetHandoff | null = null;
    try {
      const raw = sessionStorage.getItem(RETARGET_STORAGE_KEY);
      sessionStorage.removeItem(RETARGET_STORAGE_KEY);
      handoff = raw ? (JSON.parse(raw) as RetargetHandoff) : null;
    } catch {
      handoff = null;
    }
    if (!handoff || !Array.isArray(handoff.rows) || handoff.rows.length === 0) return;
    const label = `${handoff.label} from ${handoff.fromBroadcast}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the handoff after mount
    setAudience({ type: 'csv', csvContacts: handoff.rows, csvLabel: label });
    setName(`${handoff.fromBroadcast} - ${handoff.label}`.slice(0, 120));
    const count = handoff.rows.length;
    setRetargetNote(
      `Retargeting ${count.toLocaleString('en-IN')} ${count === 1 ? 'person' : 'people'}: ${label}. Pick a template to continue.`,
    );
  }, []);

  async function handleSend(scheduledAt?: string) {
    if (!template) return;

    if (abActive) {
      try {
        const { experimentId } = await createAndSendExperiment(
          {
            name,
            audience,
            variants: [{ template, variables, headerMediaUrl }, ...abExtra],
            testShare: abSettings.testShare,
            waitMinutes: abSettings.waitMinutes,
            metric: abSettings.metric,
            autoSend: abSettings.autoSend,
          },
          { scheduledAt: scheduledAt ?? null },
        );
        toast.success(tAb('toastStarted'));
        router.push(`/broadcasts/tests/${experimentId}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('broadcastFailed'));
      }
      return;
    }

    try {
      const { broadcastId, interruption } = await createAndSendBroadcast({
        name,
        template,
        audience: {
          type: audience.type,
          tagIds: audience.tagIds,
          customField: audience.customField,
          csvContacts: audience.csvContacts,
          excludeTagIds: audience.excludeTagIds,
          countryCode: audience.countryCode,
          segmentId: audience.segmentId,
          segmentName: audience.segmentName,
          segmentFilters: audience.segmentFilters,
        },
        variables,
        headerMediaUrl,
      }, { scheduledAt: scheduledAt ?? null });
      if (scheduledAt) toast.success(tSchedule('toastScheduled'));
      else toast.success(tSchedule('toastStarted'));
      if (interruption === 'lease_lost') toast.warning(t('toastSendTakenOver'));
      if (interruption === 'lease_error') toast.error(t('toastSendInterrupted'));
      if (interruption === 'paused') toast.warning(tSafety('toastPaused'));
      router.push(`/broadcasts/${broadcastId}`);
    } catch (err) {
      // Previously swallowed with console.error — the wizard would
      // just no-op, leaving the user confused. Surface the reason.
      const message = err instanceof Error ? err.message : t('broadcastFailed');
      console.error('Broadcast failed:', err);
      toast.error(message);
    }
  }

  /**
   * Writes a draft broadcast row — no recipients, no sending. The user
   * can revisit it via the list page to finish the flow later. We
   * don't persist the in-progress audience/variable config here
   * because the current schema doesn't carry it past `audience_filter`
   * and `template_variables`; those are enough for the user to
   * recognize the draft but not to exactly round-trip into the wizard.
   * A full resume-draft UX is a future polish.
   */
  async function handleSaveDraft() {
    if (!template || !name.trim()) {
      toast.error(t('toastGiveName'));
      return;
    }
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      toast.error(t('toastNotSignedIn'));
      return;
    }
    if (!accountId) {
      toast.error(t('toastNotLinked'));
      return;
    }

    const { error } = await supabase.from('broadcasts').insert({
      user_id: user.id,
      account_id: accountId,
      name: name.trim(),
      template_name: template.name,
      template_language: template.language ?? 'en_US',
      template_variables: variables,
      audience_filter: {
        type: audience.type,
        tagIds: audience.tagIds,
        countryCode: audience.countryCode,
        segmentId: audience.segmentId,
        segmentName: audience.segmentName,
        segmentFilters: audience.segmentFilters,
      },
      status: 'draft',
      total_recipients: 0,
      sent_count: 0,
      delivered_count: 0,
      read_count: 0,
      replied_count: 0,
      failed_count: 0,
    });

    if (error) {
      toast.error(t('toastFailedDraft', { error: error.message }));
      return;
    }
    toast.success(t('toastDraftSaved'));
    router.push('/broadcasts');
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('subtitle')}
        </p>
      </div>

      {retargetNote && (
        <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm text-foreground">
          <Target className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>{retargetNote}</p>
        </div>
      )}

      {/* Step Indicator */}
      <div className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isActive = index === currentStep;
          const isCompleted = index < currentStep;

          return (
            <div key={step.key} className="flex flex-1 items-center">
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition-all ${
                    isCompleted
                      ? 'bg-primary text-primary-foreground'
                      : isActive
                        ? 'border-2 border-primary bg-primary/10 text-primary'
                        : 'border border-border bg-muted text-muted-foreground'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : index + 1}
                </div>
                <span
                  className={`hidden text-sm font-medium sm:block ${
                    isActive ? 'text-foreground' : isCompleted ? 'text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {t(`steps.${step.label}`)}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  className={`mx-3 h-px flex-1 ${
                    index < currentStep ? 'bg-primary' : 'bg-muted'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Step Content */}
      <div className="relative min-h-[400px]">
        <div
          className="transition-all duration-300 ease-in-out"
          style={{
            opacity: isProcessing ? 0.6 : 1,
            pointerEvents: isProcessing ? 'none' : 'auto',
          }}
        >
          {currentStep === 0 && (
            <Step1ChooseTemplate
              selectedTemplate={template}
              onSelect={setTemplate}
              onNext={() => setCurrentStep(1)}
              onBack={() => router.push('/broadcasts')}
            />
          )}
          {currentStep === 1 && (
            <Step2SelectAudience
              audience={audience}
              onUpdate={setAudience}
              onNext={() => setCurrentStep(2)}
              onBack={() => setCurrentStep(0)}
            />
          )}
          {currentStep === 2 && template && (
            <Step3Personalize
              template={template}
              variables={variables}
              onUpdate={setVariables}
              csvColumns={audience.type === 'csv' ? audience.csvColumns : undefined}
              csvSample={audience.type === 'csv' ? audience.csvContacts?.[0]?.values : undefined}
              headerMediaUrl={headerMediaUrl}
              onHeaderMediaUrlChange={setHeaderMediaUrl}
              onNext={() => setCurrentStep(3)}
              onBack={() => setCurrentStep(1)}
            />
          )}
          {currentStep === 3 && template && (
            <Step4ScheduleSend
              name={name}
              onNameChange={setName}
              template={template}
              audience={audience}
              onSend={handleSend}
              onSaveDraft={handleSaveDraft}
              onBack={() => setCurrentStep(2)}
              isProcessing={isProcessing}
              progress={progress}
              abActive={abActive}
              abBlocked={abEnabled && abExtra.length === 0}
              abTest={
                <AbTestSetup
                  enabled={abEnabled}
                  onEnabledChange={setAbEnabled}
                  settings={abSettings}
                  onSettingsChange={setAbSettings}
                  mainTemplate={template}
                  extra={abExtra}
                  onExtraChange={setAbExtra}
                  reach={reach}
                  csvColumns={audience.type === 'csv' ? audience.csvColumns : undefined}
                  csvSample={audience.type === 'csv' ? audience.csvContacts?.[0]?.values : undefined}
                  disabled={isProcessing}
                />
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
