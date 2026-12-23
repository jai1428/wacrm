'use client';

import { useEffect, useState } from 'react';
import { Loader2, MessageCircleReply, PieChart } from 'lucide-react';
import { toast } from 'sonner';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';

interface Features {
  insights_enabled: boolean;
  follow_up_enabled: boolean;
  follow_up_after_hours: number;
  follow_up_start_hour: number;
  follow_up_end_hour: number;
}

const DEFAULTS: Features = {
  insights_enabled: false,
  follow_up_enabled: false,
  follow_up_after_hours: 4,
  follow_up_start_hour: 9,
  follow_up_end_hour: 20,
};

const hourLabel = (h: number) => (h === 0 || h === 24 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM`);

/** Owners and admins switch AI Insights and AI follow-up on or off. */
export function AiFeaturesCard() {
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [features, setFeatures] = useState<Features | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    createClient()
      .from('ai_features')
      .select('insights_enabled, follow_up_enabled, follow_up_after_hours, follow_up_start_hour, follow_up_end_hour')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => setFeatures({ ...DEFAULTS, ...((data as Partial<Features> | null) ?? {}) }));
    fetch('/api/ai/config')
      .then((r) => r.json())
      .then((d) => setAiReady(Boolean(d?.configured)))
      .catch(() => setAiReady(false));
  }, [accountId]);

  async function save(patch: Partial<Features>) {
    if (!accountId || !features) return;
    const next = { ...features, ...patch };
    if (next.follow_up_end_hour <= next.follow_up_start_hour) {
      toast.error('The end of sending hours must be after the start.');
      return;
    }
    setFeatures(next);
    setSaving(true);
    const { error } = await createClient()
      .from('ai_features')
      .upsert({ account_id: accountId, ...next, updated_at: new Date().toISOString() }, { onConflict: 'account_id' });
    setSaving(false);
    if (error) {
      toast.error("Couldn't save. Please try again.");
      setFeatures(features);
    }
  }

  const selectCls = 'h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60';
  const locked = !isAdmin || saving;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground">More AI help</CardTitle>
        <CardDescription className="text-muted-foreground">
          Uses your AI setup above. With Metawox AI, each use is paid from the AI wallet; both stop when it runs out.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {aiReady === false && isAdmin && (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            Set up AI above first. These features switch on as soon as AI is ready.
          </p>
        )}
        {!isAdmin && <p className="text-xs text-muted-foreground">Only owners and admins can change these.</p>}
        {features === null ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <PieChart className="size-4 text-primary" aria-hidden />
                  AI Insights
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  When a chat is closed, AI notes what it was about, how the customer felt, and a one-line summary. See trends in the
                  Insights tab.
                </p>
              </div>
              <Switch
                checked={features.insights_enabled}
                onCheckedChange={(v) => save({ insights_enabled: v })}
                disabled={locked}
                aria-label="AI Insights"
              />
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <MessageCircleReply className="size-4 text-primary" aria-hidden />
                    AI follow-up
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    When a lead goes quiet after your reply, AI sends one short, polite nudge in their language, while WhatsApp&apos;s
                    24-hour window is still open. Never for closed chats, closed outcomes, or anyone who asked you to stop.
                  </p>
                </div>
                <Switch
                  checked={features.follow_up_enabled}
                  onCheckedChange={(v) => save({ follow_up_enabled: v })}
                  disabled={locked}
                  aria-label="AI follow-up"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <label className="flex items-center gap-1.5">
                  Wait
                  <select
                    value={features.follow_up_after_hours}
                    onChange={(e) => save({ follow_up_after_hours: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {[1, 2, 3, 4, 6, 8, 12, 16, 20].map((h) => (
                      <option key={h} value={h}>
                        {h} {h === 1 ? 'hour' : 'hours'}
                      </option>
                    ))}
                  </select>
                  after the last reply
                </label>
                <label className="flex items-center gap-1.5">
                  Send between
                  <select
                    value={features.follow_up_start_hour}
                    onChange={(e) => save({ follow_up_start_hour: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  and
                  <select
                    value={features.follow_up_end_hour}
                    onChange={(e) => save({ follow_up_end_hour: Number(e.target.value) })}
                    disabled={locked}
                    className={selectCls}
                  >
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  (India time)
                </label>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
