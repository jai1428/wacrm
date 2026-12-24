'use client';

import { useTranslations } from 'next-intl';
import { Wallet } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { WalletsPanel } from '@/components/settings/wallets-panel';

export default function WalletPage() {
  const t = useTranslations('Pages');
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Wallet}
        title={t('wallet.title')}
        description={t('wallet.description')}
      />
      <WalletsPanel />
    </div>
  );
}
