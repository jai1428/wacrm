'use client';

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
        Cost estimate: no Meta rate is on file for this country yet, so Metawox takes no fee. Meta still bills your
        WhatsApp Business account at its own rate.
      </p>
    );
  }

  const meta = recipients * est.metaRateInr;
  const feeUnits = recipients * est.feeUnitsPerMessage;
  const short = est.enforced && !est.internal && feeUnits > est.messageBalanceUnits;

  return (
    <div className="space-y-1.5 border-t border-border pt-3 text-sm">
      <p className="text-xs font-medium text-foreground">
        Estimated cost for {recipients.toLocaleString('en-IN')} {category.toLowerCase()} messages
        {est.country ? ` to ${est.country}` : ''}
      </p>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">Meta charge (billed by Meta to your WhatsApp account)</span>
        <span className="tabular-nums text-foreground">about {inr(meta)}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">
          {est.internal ? 'Metawox fee (team workspace, none)' : `Metawox fee (${est.feePct}% of Meta's rate, from message wallet)`}
        </span>
        <span className="tabular-nums text-foreground">about {formatMessageUnits(feeUnits)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Meta&apos;s rate is ₹{est.metaRateInr} a message before GST. Only delivered messages are charged. Message wallet
        balance: {inr(est.messageBalanceUnits / MESSAGE_UNITS_PER_RUPEE)}.
      </p>
      {short && (
        <p className="text-xs font-medium text-destructive">
          Your message wallet won&apos;t cover this broadcast; sending stops when it runs out.{' '}
          <Link href="/settings?tab=wallets" className="underline">
            Recharge
          </Link>
        </p>
      )}
    </div>
  );
}
