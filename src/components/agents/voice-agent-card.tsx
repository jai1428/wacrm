'use client';

// AI agents → Setup → Voice agent (roadmap #34A, beta): the AI answers
// WhatsApp calls with the workspace's own OpenAI key. Owners and admins.

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, PhoneCall } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

const VOICES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'];
const MODELS = ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'];

interface Settings {
  enabled: boolean;
  model: string;
  voice: string;
  answerMode: 'unanswered' | 'always';
  ringSeconds: number;
  greeting: string;
  instructions: string;
}

interface LastCall {
  id: string;
  customer_name: string | null;
  customer_number: string | null;
  status: string;
  duration_sec: number | null;
  ai_handled: boolean;
  ai_error: string | null;
  created_at: string;
}

const DEFAULTS: Settings = { enabled: false, model: MODELS[0], voice: 'marin', answerMode: 'unanswered', ringSeconds: 20, greeting: '', instructions: '' };
const selectClass = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm';

export function VoiceAgentCard() {
  const t = useTranslations('VoiceAgent');
  const format = useFormatter();
  const [hidden, setHidden] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [calls, setCalls] = useState<LastCall[]>([]);

  const load = useCallback(async () => {
    const res = await fetch('/api/voice-agent').catch(() => null);
    if (res?.status === 403) {
      setHidden(true);
      return;
    }
    const body = (await res?.json().catch(() => ({}))) as { settings?: Settings | null; hasKey?: boolean; ownKeysAllowed?: boolean; lastCalls?: LastCall[] };
    // The voice agent runs on the workspace's own OpenAI key: hidden until the platform allows own keys (#80).
    if (body.ownKeysAllowed === false) {
      setHidden(true);
      return;
    }
    setS(body.settings ?? DEFAULTS);
    setHasKey(Boolean(body.hasKey));
    setCalls(body.lastCalls ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on mount
    void load();
  }, [load]);

  async function save(next: Settings, newKey?: string) {
    setSaving(true);
    const res = await fetch('/api/voice-agent', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...next, ...(newKey !== undefined ? { apiKey: newKey } : {}) }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string; enabled?: boolean; hasKey?: boolean };
    setSaving(false);
    if (!res?.ok) {
      const map: Record<string, string> = { bad_key: t('errBadConn'), bad_key_format: t('errConnFormat'), no_model: t('errNoModel'), check_failed: t('errCheck') };
      toast.error(map[body.error ?? ''] ?? t('error'));
      return;
    }
    setKey('');
    setHasKey(Boolean(body.hasKey));
    setS({ ...next, enabled: Boolean(body.enabled) });
    toast.success(t('saved'));
  }

  if (hidden) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PhoneCall className="h-4 w-4" aria-hidden />
          {t('title')}
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{t('beta')}</span>
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!loaded ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
        ) : (
          <>
            <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium">{t('enable')}</p>
                <p className="text-xs text-muted-foreground">{hasKey ? t('enableHint') : t('needConn')}</p>
              </div>
              <Switch
                checked={s.enabled}
                disabled={!hasKey || saving}
                onCheckedChange={(v) => void save({ ...s, enabled: v })}
                aria-label={t('enable')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="voice-key">{t('connLabel')}</Label>
              <div className="flex gap-2">
                <Input
                  id="voice-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder={hasKey ? t('connSaved') : 'sk-…'}
                />
                <Button type="button" disabled={saving || !key.trim()} onClick={() => void save(s, key.trim())}>
                  {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
                  {t('connSave')}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('connHint')}</p>
              {hasKey && (
                <button type="button" className="text-xs text-destructive hover:underline" onClick={() => void save({ ...s, enabled: false }, '')}>
                  {t('connRemove')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="voice-mode">{t('modeLabel')}</Label>
                <select id="voice-mode" className={selectClass} value={s.answerMode} onChange={(e) => setS({ ...s, answerMode: e.target.value as Settings['answerMode'] })}>
                  <option value="unanswered">{t('modeUnanswered')}</option>
                  <option value="always">{t('modeAlways')}</option>
                </select>
              </div>
              {s.answerMode === 'unanswered' && (
                <div className="space-y-1.5">
                  <Label htmlFor="voice-ring">{t('ringLabel')}</Label>
                  <Input id="voice-ring" type="number" min={5} max={40} value={s.ringSeconds} onChange={(e) => setS({ ...s, ringSeconds: Number(e.target.value) })} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="voice-voice">{t('voiceLabel')}</Label>
                <select id="voice-voice" className={selectClass} value={s.voice} onChange={(e) => setS({ ...s, voice: e.target.value })}>
                  {VOICES.map((v) => (
                    <option key={v} value={v}>
                      {v[0].toUpperCase() + v.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="voice-model">{t('modelLabel')}</Label>
                <select id="voice-model" className={selectClass} value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })}>
                  <option value={MODELS[0]}>{t('modelBest')}</option>
                  <option value={MODELS[1]}>{t('modelMini')}</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="voice-greeting">{t('greetingLabel')}</Label>
              <Input id="voice-greeting" maxLength={300} value={s.greeting} onChange={(e) => setS({ ...s, greeting: e.target.value })} placeholder={t('greetingPlaceholder')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="voice-instructions">{t('instructionsLabel')}</Label>
              <Textarea id="voice-instructions" rows={4} maxLength={4000} value={s.instructions} onChange={(e) => setS({ ...s, instructions: e.target.value })} placeholder={t('instructionsPlaceholder')} />
              <p className="text-xs text-muted-foreground">{t('instructionsHint')}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={() => void save(s)} disabled={saving}>
                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
                {t('save')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('costNote')}</p>
            </div>

            {calls.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-4">
                <p className="text-sm font-medium">{t('recent')}</p>
                <ul className="space-y-1 text-sm">
                  {calls.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="truncate">{c.customer_name || c.customer_number}</span>
                      <span className="text-xs text-muted-foreground">
                        {format.dateTime(new Date(c.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
                        {' · '}
                        {c.ai_error ? <span className="text-destructive">{c.ai_error}</span> : t('answeredByAi', { seconds: c.duration_sec ?? 0 })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
