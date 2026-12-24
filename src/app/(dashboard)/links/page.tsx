'use client';

import { useTranslations } from 'next-intl';
import { QrCode } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { LinksPanel } from '@/components/settings/links-panel';
import { WebsiteChatPanel } from '@/components/settings/website-chat-panel';

export default function LinksPage() {
  const t = useTranslations('Pages');
  return (
    <div className="space-y-6">
      <PageHeader
        icon={QrCode}
        title={t('links.title')}
        description={t('links.description')}
      />
      <LinksPanel />
      <WebsiteChatPanel />
    </div>
  );
}
