'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { CodeField } from './code-field';
import { BRAND } from '@/lib/brand';

interface Enrollment {
  factorId: string;
  qr: string;
  secret: string;
}

/**
 * Turn on 2-step verification with an authenticator app (roadmap #38).
 * Used on the required-setup page and inside Login & security.
 */
export function TwoStepSetup({ onDone, submitLabel }: { onDone: () => void; submitLabel?: string }) {
  const t = useTranslations('TwoStep');
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const supabase = createClient();
      // Clear any half-finished setup from an earlier try.
      const { data: factors } = await supabase.auth.mfa.listFactors();
      for (const f of factors?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `${BRAND.name} ${new Date().toISOString().slice(0, 19)}`,
        issuer: BRAND.name,
      });
      if (enrollError || !data) {
        setError(t('startFailed'));
        return;
      }
      setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [t]);

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollment || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({
      factorId: enrollment.factorId,
      code,
    });
    if (verifyError) {
      setError(t('wrongCodeSetup'));
      setBusy(false);
      setCode('');
      return;
    }
    onDone();
  }

  return (
    <ol className="space-y-5 text-sm">
      <li className="space-y-1">
        <p className="font-semibold text-foreground">{t('step1')}</p>
        <p className="text-muted-foreground">{t('step1Hint')}</p>
      </li>
      <li className="space-y-3">
        <p className="font-semibold text-foreground">{t('step2')}</p>
        <div className="flex justify-center">
          {enrollment ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={enrollment.qr}
              alt={t('qrAlt')}
              width={184}
              height={184}
              className="rounded-lg border border-border bg-white p-2"
            />
          ) : (
            <div className="flex h-[184px] w-[184px] items-center justify-center rounded-lg border border-border px-4 text-center text-xs text-muted-foreground">
              {error ? t('notStarted') : t('preparing')}
            </div>
          )}
        </div>
        {enrollment && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowSecret((s) => !s)}
              className="text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              {showSecret ? t('hideKey') : t('showKey')}
            </button>
            {showSecret && (
              <p className="mt-2 break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">{enrollment.secret}</p>
            )}
          </div>
        )}
      </li>
      <li className="space-y-3">
        <p className="font-semibold text-foreground">{t('step3')}</p>
        <form onSubmit={onVerify} className="space-y-4">
          <CodeField value={code} onChange={setCode} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={!enrollment || code.length !== 6 || busy}>
            {busy ? t('checking') : (submitLabel ?? t('turnOn'))}
          </Button>
        </form>
      </li>
    </ol>
  );
}
