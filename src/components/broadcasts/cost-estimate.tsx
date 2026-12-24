'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatMessageUnits, MESSAGE_UNITS_PER_RUPEE } from '@/lib/wallets/levels';

interface Estimate {
  country: string | null;
  metaRateInr: number | null;
  feeUnitsPerMessage: number;
  feePct: number;
  internal: boolean;
  enforced: boolean;
  messageBalanceUnits: number;
}

function inr(rupees: number) {
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: rupees < 100 ? 2 : 0 })}`;
}

/**
 * What a broadcast is likely to cost before it is sent: Meta's charge
 * (billed by Meta to the customer's own WhatsApp Business account) and
 * the Metawox fee (from the message wallet). Every recipient is
 * assumed to receive it; numbers not on WhatsApp are not charged.
 */
export function CostEstimate({
  category,
  dial,
  recipients,
}: {
  category: string;
  dial?: string;
  recipients: number | null;
}) {
  const t = useTranslations('CostEstimate');
  const format = useFormatter();
  const [est, setEst] = useState<Estimate | null>(null);

  useEffect(() => {
    let cancelled = false;
    const q = new URLSearchParams({ category });
    if (dial) q.set('dial', dial);
    fetch(`/api/billing/estimate?${q}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setEst(d))
      .catch(() => !cancelled && setEst(null));
    return () => {
      cancelled = true;
    };
  }, [category, dial]);

  if (!est || recipients === null) return null;
  if (est.metaRateInr === null) {
    return (
      <p className="border-t border-border pt-3 text-xs text-muted-foreground">
        {t('noRate')}
      </p>
    );
  }

  const meta = recipients * est.metaRateInr;
  const feeUnits = recipients * est.feeUnitsPerMessage;
  const short = est.enforced && !est.internal && feeUnits > est.messageBalanceUnits;

  return (
    <div className="space-y-1.5 border-t border-border pt-3 text-sm">
      <p className="text-xs font-medium text-foreground">
        {est.country
          ? t('titleCountry', { count: format.number(recipients), category: category.toLowerCase(), country: est.country })
          : t('title', { count: format.number(recipients), category: category.toLowerCase() })}
      </p>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{t('meta')}</span>
        <span className="tabular-nums text-foreground">{t('about', { amount: inr(meta) })}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">
          {est.internal ? t('feeTeam') : t('fee', { pct: est.feePct })}
        </span>
        <span className="tabular-nums text-foreground">{t('about', { amount: formatMessageUnits(feeUnits) })}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('rate', { rate: String(est.metaRateInr), balance: inr(est.messageBalanceUnits / MESSAGE_UNITS_PER_RUPEE) })}
      </p>
      {short && (
        <p className="text-xs font-medium text-destructive">
          {t('short')}{' '}
          <Link href="/wallet" className="underline">
            {t('recharge')}
          </Link>
        </p>
      )}
    </div>
  );
}
