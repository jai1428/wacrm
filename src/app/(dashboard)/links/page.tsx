'use client';

import { QrCode } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { LinksPanel } from '@/components/settings/links-panel';
import { WebsiteChatPanel } from '@/components/settings/website-chat-panel';

export default function LinksPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={QrCode}
        title="Links & QR"
        description="WhatsApp links, QR codes, a WhatsApp button and an AI chat agent for your website."
      />
      <LinksPanel />
      <WebsiteChatPanel />
    </div>
  );
}
