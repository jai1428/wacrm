'use client';

import { useTranslations } from 'next-intl';
import { Megaphone } from 'lucide-react';

import { AdConversionsCard } from '@/components/ads/ad-conversions-card';
import { AdsReport } from '@/components/ads/ads-report';
import { PageHeader } from '@/components/layout/page-header';

export default function AdsPage() {
  const t = useTranslations('Pages');
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={t('ads.title')}
        description={t('ads.description')}
      />
      <AdsReport />
      <AdConversionsCard />
    </div>
  );
}
