'use client';

import { Megaphone } from 'lucide-react';

import { AdConversionsCard } from '@/components/ads/ad-conversions-card';
import { AdsReport } from '@/components/ads/ads-report';

export default function AdsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground">
          <Megaphone className="size-5 text-primary" aria-hidden />
          Ads
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          See which Facebook and Instagram click-to-WhatsApp ads bring chats, leads and sales.
        </p>
      </div>
      <AdsReport />
      <AdConversionsCard />
    </div>
  );
}
