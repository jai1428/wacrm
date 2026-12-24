'use client';

import { Megaphone } from 'lucide-react';

import { AdConversionsCard } from '@/components/ads/ad-conversions-card';
import { AdsReport } from '@/components/ads/ads-report';
import { PageHeader } from '@/components/layout/page-header';

export default function AdsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title="Ads"
        description="See which Facebook and Instagram click-to-WhatsApp ads bring chats, leads and sales."
      />
      <AdsReport />
      <AdConversionsCard />
    </div>
  );
}
