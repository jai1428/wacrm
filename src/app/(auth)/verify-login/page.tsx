'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { CodeField } from '@/components/security/code-field';
import { GatePage, safeNext } from '@/components/security/gate-page';

export default function VerifyLoginPage() {
  return (
    <Suspense fallback={null}>
      <VerifyLogin />
    </Suspense>
  );
}

function VerifyLogin() {
  const t = useTranslations('TwoStep');
  const next = safeNext(useSearchParams().get('next'));
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === 'verified');
    if (!factor) {
      window.location.href = next;
      return;
    }
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (verifyError) {
      setError(t('wrongCode'));
      setBusy(false);
      setCode('');
      return;
    }
    window.location.href = next;
  }

  return (
    <GatePage title={t('verifyTitle')} description={t('verifyDesc')}>
      <form onSubmit={onSubmit} className="space-y-4">
        <CodeField value={code} onChange={setCode} autoFocus />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={code.length !== 6 || busy}>
          {busy ? t('checking') : t('verify')}
        </Button>
      </form>
      <p className="text-center text-xs text-muted-foreground">{t('lostPhone')}</p>
    </GatePage>
  );
}
