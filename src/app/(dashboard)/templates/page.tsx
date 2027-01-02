'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BarChart3, FileText, MessageSquareText, Zap } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { QuickRepliesManager } from '@/components/settings/quick-replies-manager';
import { TemplateManager } from '@/components/settings/template-manager';
import { TemplatePerformance } from '@/components/templates/template-performance';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/use-auth';
import { hasMinRole } from '@/lib/auth/roles';

type Tab = 'templates' | 'quick-replies' | 'performance';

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
  const ts = useTranslations('TemplateStats');
  const { accountRole } = useAuth();
  const canSeeStats = accountRole ? hasMinRole(accountRole, 'agent') : false;
  const asked = searchParams.get('tab');
  const tab: Tab =
    asked === 'quick-replies' ? 'quick-replies' : asked === 'performance' && canSeeStats ? 'performance' : 'templates';

  return (
    <div>
      <PageHeader
        icon={FileText}
        title={t('templates.title')}
        description={t('templates.description')}
      />
      <Tabs
        value={tab}
        onValueChange={(v) => router.replace(v === 'templates' ? '/templates' : `/templates?tab=${v}`, { scroll: false })}
        className="mt-6"
      >
        <TabsList>
          <TabsTrigger value="templates">
            <MessageSquareText className="mr-1.5 h-4 w-4" aria-hidden /> {t('templates.whatsapp')}
          </TabsTrigger>
          <TabsTrigger value="quick-replies">
            <Zap className="mr-1.5 h-4 w-4" aria-hidden /> {t('templates.quickReplies')}
          </TabsTrigger>
          {canSeeStats ? (
            <TabsTrigger value="performance">
              <BarChart3 className="mr-1.5 h-4 w-4" aria-hidden /> {ts('tab')}
            </TabsTrigger>
          ) : null}
        </TabsList>
        <TabsContent value="templates" className="mt-4">
          <TemplateManager />
        </TabsContent>
        <TabsContent value="quick-replies" className="mt-4">
          <QuickRepliesManager />
        </TabsContent>
        {canSeeStats ? (
          <TabsContent value="performance" className="mt-4">
            <TemplatePerformance />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
