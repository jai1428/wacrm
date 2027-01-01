'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Sparkles, Settings2, BarChart3, PieChart } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiControlsCard } from '@/components/agents/ai-controls-card';
import { AiUsageLog } from '@/components/agents/ai-usage-log';
import { AiConfig } from '@/components/settings/ai-config';
import { AiFeaturesCard } from '@/components/agents/ai-features-card';
import { VoiceAgentCard } from '@/components/agents/voice-agent-card';
import { InsightsPanel } from '@/components/agents/insights-panel';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'setup' | 'insights' | 'usage';

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const tc = useTranslations('AiControls');
  const { accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const [tab, setTab] = useState<Tab>('playground');
  const [decided, setDecided] = useState(false);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // A link such as a limit notification can open a tab directly.
        const wanted = new URLSearchParams(window.location.search).get('tab');
        if (wanted === 'usage' || wanted === 'insights' || wanted === 'setup' || wanted === 'playground') {
          if (!cancelled) setTab(wanted);
          return;
        }
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setTab(data?.configured ? 'playground' : 'setup');
      } catch {
        if (!cancelled) setTab('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="flex items-center gap-2">
        <Bot className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t('title')}
        </h1>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('description')}
      </p>

      {decided && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="mt-6"
        >
          <TabsList>
            <TabsTrigger value="playground">
              <Sparkles className="mr-1.5 h-4 w-4" /> {t('tabPlayground')}
            </TabsTrigger>
            <TabsTrigger value="setup">
              <Settings2 className="mr-1.5 h-4 w-4" /> {t('tabSetup')}
            </TabsTrigger>
            <TabsTrigger value="insights">
              <PieChart className="mr-1.5 h-4 w-4" /> Insights
            </TabsTrigger>
            {canViewUsage && (
              <TabsTrigger value="usage">
                <BarChart3 className="mr-1.5 h-4 w-4" /> {tc('tab')}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="playground" className="mt-4">
            <AiPlayground onGoToSetup={() => setTab('setup')} />
          </TabsContent>

          <TabsContent value="setup" className="mt-4 space-y-6">
            <AiConfig />
            <AiFeaturesCard />
            <VoiceAgentCard />
          </TabsContent>

          <TabsContent value="insights" className="mt-4">
            <InsightsPanel />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="usage" className="mt-4 space-y-6">
              <AiControlsCard />
              <AiUsageCard />
              <AiUsageLog />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
