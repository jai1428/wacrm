import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';

import { clientIpFromHeaders } from '@/lib/security/ip';
import { GatePage } from '@/components/security/gate-page';

export const dynamic = 'force-dynamic';

/** Shown when the workspace only allows certain networks. */
export default async function BlockedPage() {
  const t = await getTranslations('TwoStep');
  const ip = clientIpFromHeaders(await headers()) ?? t('unknownIp');
  return (
    <GatePage title={t('blockedTitle')} description={t('blockedDesc')}>
      <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-center">
        <p className="text-xs text-muted-foreground">{t('yourIp')}</p>
        <p className="mt-1 font-mono text-base text-foreground">{ip}</p>
      </div>
      <p className="text-center text-sm text-muted-foreground">{t('blockedHint')}</p>
    </GatePage>
  );
}
