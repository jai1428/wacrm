'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Megaphone } from 'lucide-react';

import { AdConversionsCard } from '@/components/ads/ad-conversions-card';
import { AdSpendCard } from '@/components/ads/ad-spend-card';
import { AdsReport } from '@/components/ads/ads-report';
import { PageHeader } from '@/components/layout/page-header';

export default function AdsPage() {
  const t = useTranslations('Pages');
  const [version, setVersion] = useState(0);
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={t('ads.title')}
        description={t('ads.description')}
      />
      <AdsReport refreshKey={version} />
      <AdSpendCard onChanged={() => setVersion((v) => v + 1)} />
      <AdConversionsCard />
    </div>
  );
}
