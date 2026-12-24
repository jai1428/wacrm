'use client';

import { useTranslations } from 'next-intl';

import { TwoStepSetup } from '@/components/security/two-step-setup';
import { GatePage } from '@/components/security/gate-page';

/** Shown when the workspace requires 2-step and this person has not set it up. */
export default function SetupTwoStepPage() {
  const t = useTranslations('TwoStep');
  return (
    <GatePage title={t('requiredTitle')} description={t('requiredDesc')}>
      <TwoStepSetup
        submitLabel={t('turnOnContinue')}
        onDone={() => {
          window.location.href = '/dashboard';
        }}
      />
    </GatePage>
  );
}
