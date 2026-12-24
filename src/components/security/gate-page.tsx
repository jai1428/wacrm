'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

import { BrandHeroLogo } from '@/components/layout/brand-logo';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { createClient } from '@/lib/supabase/client';

/** Frame for the sign-in gate pages: verify code, required setup, blocked network. */
export function GatePage({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md border-border bg-card">
        <CardHeader className="items-center text-center">
          <BrandHeroLogo className="mb-4" />
          <CardTitle className="text-xl text-foreground">{title}</CardTitle>
          <CardDescription className="text-muted-foreground">{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {children}
          <div className="text-center">
            <SignOutLink />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function SignOutLink() {
  const t = useTranslations('TwoStep');
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await createClient().auth.signOut();
        window.location.href = '/login';
      }}
      className="text-sm font-medium text-primary underline-offset-4 hover:underline disabled:opacity-60"
    >
      {busy ? t('signingOut') : t('signOut')}
    </button>
  );
}

/** Only same-site app paths, so ?next= cannot send people elsewhere. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/dashboard';
  return next;
}
