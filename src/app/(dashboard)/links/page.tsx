'use client';

import { QrCode } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { LinksPanel } from '@/components/settings/links-panel';

export default function LinksPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={QrCode}
        title="Links & QR"
        description="WhatsApp links, QR codes and a website chat button, each counting the leads it brings."
      />
      <LinksPanel />
    </div>
  );
}
