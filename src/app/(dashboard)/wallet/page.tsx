'use client';

import { Wallet } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { WalletsPanel } from '@/components/settings/wallets-panel';

export default function WalletPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Wallet}
        title="Wallet"
        description="Balances for WhatsApp messages and Metawox AI, top-ups and every charge."
      />
      <WalletsPanel />
    </div>
  );
}
