'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileText, MessageSquareText, Zap } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { QuickRepliesManager } from '@/components/settings/quick-replies-manager';
import { TemplateManager } from '@/components/settings/template-manager';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type Tab = 'templates' | 'quick-replies';

export default function TemplatesPage() {
  return (
    <Suspense fallback={null}>
      <TemplatesPageInner />
    </Suspense>
  );
}

function TemplatesPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('Pages');
  const tab: Tab = searchParams.get('tab') === 'quick-replies' ? 'quick-replies' : 'templates';

  return (
    <div>
      <PageHeader
        icon={FileText}
        title={t('templates.title')}
        description={t('templates.description')}
      />
      <Tabs
        value={tab}
        onValueChange={(v) => router.replace(v === 'quick-replies' ? '/templates?tab=quick-replies' : '/templates', { scroll: false })}
        className="mt-6"
      >
        <TabsList>
          <TabsTrigger value="templates">
            <MessageSquareText className="mr-1.5 h-4 w-4" aria-hidden /> {t('templates.whatsapp')}
          </TabsTrigger>
          <TabsTrigger value="quick-replies">
            <Zap className="mr-1.5 h-4 w-4" aria-hidden /> {t('templates.quickReplies')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="templates" className="mt-4">
          <TemplateManager />
        </TabsContent>
        <TabsContent value="quick-replies" className="mt-4">
          <QuickRepliesManager />
        </TabsContent>
      </Tabs>
    </div>
  );
}
