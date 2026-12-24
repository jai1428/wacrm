'use client';

import { useTranslations } from 'next-intl';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Six-digit code from an authenticator app. */
export function CodeField({
  value,
  onChange,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const t = useTranslations('TwoStep');
  return (
    <div className="space-y-2">
      <Label htmlFor="two-step-code">{t('codeLabel')}</Label>
      <Input
        id="two-step-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="text-center font-mono text-2xl tracking-[0.4em]"
        placeholder="000000"
      />
    </div>
  );
}
