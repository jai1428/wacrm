'use client';

// WhatsApp Calling (roadmap #33): the call panel shown on every page.
// Rings for incoming calls, answers them in this browser, places
// outgoing calls started from a chat, and shows the call in progress.

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Mic, MicOff, Phone, PhoneIncoming, PhoneOff } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { formatCallDuration } from '@/lib/calls/webhook';
import {
  answerCall,
  applyAnswer,
  callsSupported,
  getMicrophone,
  offerCall,
  startRinging,
  type CallSession,
} from '@/lib/calls/webrtc';

export interface CallRecord {
  id: string;
  direction: 'inbound' | 'outbound';
  status: string;
  agent_id: string | null;
  conversation_id: string | null;
  customer_number: string | null;
  customer_name: string | null;
  offer_sdp: string | null;
  answer_sdp: string | null;
  started_at: string | null;
  created_at: string;
}

/** Ask the call panel to call the customer in a chat. */
export function requestCall(conversationId: string, name: string) {
  window.dispatchEvent(new CustomEvent('metawox:call', { detail: { conversationId, name } }));
}

const ENDED = new Set(['completed', 'missed', 'rejected', 'failed']);
const RING_WINDOW_MS = 70_000;

type Asking = {
  conversationId: string;
  name: string;
  state: 'checking' | 'need_permission' | 'window_closed' | 'not_allowed' | 'asking' | 'asked';
};

export function CallDock() {
  const t = useTranslations('Calls');
  const { user, accountId } = useAuth();
  const canCall = useCan('send-messages');
  const [ringing, setRinging] = useState<CallRecord[]>([]);
  const [active, setActive] = useState<CallRecord | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const sessionRef = useRef<CallSession | null>(null);
  const activeRef = useRef<CallRecord | null>(null);
  activeRef.current = active;

  const hangUpLocal = useCallback(() => {
    sessionRef.current?.close();
    sessionRef.current = null;
    setActive(null);
    setMuted(false);
  }, []);

  // Live call updates for the workspace.
  useEffect(() => {
    if (!accountId || !canCall || !user) return;
    const supabase = createClient();
    let cancelled = false;

    void (async () => {
      const { data } = await supabase
        .from('whatsapp_calls')
        .select('id, direction, status, agent_id, conversation_id, customer_number, customer_name, offer_sdp, answer_sdp, started_at, created_at')
        .eq('status', 'ringing')
        .eq('direction', 'inbound')
        .gte('created_at', new Date(Date.now() - RING_WINDOW_MS).toISOString());
      if (!cancelled && data) setRinging(data as CallRecord[]);
    })();

    const channel = supabase
      .channel('calls-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'whatsapp_calls', filter: `account_id=eq.${accountId}` },
        (payload) => {
          const row = payload.new as CallRecord | undefined;
          if (!row?.id) return;
          setRinging((list) => {
            const rest = list.filter((c) => c.id !== row.id);
            return row.direction === 'inbound' && row.status === 'ringing' ? [...rest, row] : rest;
          });
          const current = activeRef.current;
          if (current && current.id === row.id) {
            setActive({ ...current, ...row, offer_sdp: current.offer_sdp });
            if (row.answer_sdp && sessionRef.current && row.direction === 'outbound') {
              void applyAnswer(sessionRef.current, row.answer_sdp).catch(() => toast.error(t('connectFailed')));
            }
            if (ENDED.has(row.status)) {
              hangUpLocal();
              if (row.status === 'rejected' && row.direction === 'outbound') toast(t('declinedToast'));
              if (row.status === 'missed' && row.direction === 'outbound') toast(t('noAnswerToast'));
            }
          }
        }
      )
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [accountId, canCall, user, hangUpLocal, t]);

  // Drop ringing calls that timed out on WhatsApp's side; tick the timer.
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
      setRinging((list) => list.filter((c) => Date.now() - new Date(c.created_at).getTime() < RING_WINDOW_MS));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const incoming = active ? null : (ringing[0] ?? null);

  // Ring while a call waits.
  useEffect(() => {
    if (!incoming) return;
    return startRinging();
  }, [incoming]);

  async function answer(call: CallRecord) {
    if (!call.offer_sdp) return;
    if (!callsSupported()) {
      toast.error(t('notSupported'));
      return;
    }
    setBusy(true);
    let mic: MediaStream;
    try {
      mic = await getMicrophone();
    } catch {
      setBusy(false);
      toast.error(t('micBlocked'));
      return;
    }
    try {
      const { call: session, sdp } = await answerCall(call.offer_sdp, mic);
      sessionRef.current = session;
      setActive({ ...call, status: 'connecting', agent_id: user?.id ?? null });
      const res = await fetch(`/api/calls/${call.id}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp }),
      }).catch(() => null);
      const body = (await res?.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res?.ok) {
        hangUpLocal();
        toast.error(body?.error === 'taken' ? t('takenByOther') : (body?.message ?? t('connectFailed')));
        return;
      }
      setActive((a) => (a && a.id === call.id ? { ...a, status: 'in_progress', started_at: new Date().toISOString() } : a));
    } catch {
      for (const track of mic.getTracks()) track.stop();
      hangUpLocal();
      toast.error(t('connectFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function decline(call: CallRecord) {
    setRinging((list) => list.filter((c) => c.id !== call.id));
    const res = await fetch(`/api/calls/${call.id}/reject`, { method: 'POST' }).catch(() => null);
    if (!res?.ok && res?.status !== 409) toast.error(t('error'));
  }

  async function hangUp() {
    const call = activeRef.current;
    hangUpLocal();
    if (call) await fetch(`/api/calls/${call.id}/end`, { method: 'POST' }).catch(() => null);
  }

  const placeCall = useCallback(
    async (conversationId: string, name: string) => {
      if (!callsSupported()) {
        toast.error(t('notSupported'));
        return;
      }
      let mic: MediaStream;
      try {
        mic = await getMicrophone();
      } catch {
        toast.error(t('micBlocked'));
        return;
      }
      setBusy(true);
      try {
        const { call: session, sdp } = await offerCall(mic);
        sessionRef.current = session;
        setActive({
          id: 'pending',
          direction: 'outbound',
          status: 'ringing',
          agent_id: user?.id ?? null,
          conversation_id: conversationId,
          customer_number: null,
          customer_name: name,
          offer_sdp: null,
          answer_sdp: null,
          started_at: null,
          created_at: new Date().toISOString(),
        });
        const res = await fetch('/api/calls/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conversationId, sdp }),
        }).catch(() => null);
        const body = (await res?.json().catch(() => ({}))) as { id?: string; error?: string; message?: string };
        if (!res?.ok || !body.id) {
          hangUpLocal();
          toast.error(body?.error === 'busy' ? t('alreadyOnCall') : (body?.message ?? t('connectFailed')));
          return;
        }
        setActive((a) => (a && a.id === 'pending' ? { ...a, id: body.id! } : a));
        // The answer can arrive before we knew the call's id; pick it up now.
        const { data: row } = await createClient()
          .from('whatsapp_calls')
          .select('status, answer_sdp, started_at')
          .eq('id', body.id)
          .maybeSingle();
        if (row?.answer_sdp && sessionRef.current) await applyAnswer(sessionRef.current, row.answer_sdp as string);
        if (row && ENDED.has(row.status as string)) hangUpLocal();
        else if (row) setActive((a) => (a && a.id === body.id ? { ...a, status: row.status as string, started_at: (row.started_at as string | null) ?? a.started_at } : a));
      } catch {
        for (const track of mic.getTracks()) track.stop();
        hangUpLocal();
        toast.error(t('connectFailed'));
      } finally {
        setBusy(false);
      }
    },
    [hangUpLocal, t, user?.id]
  );

  // "Call" from a chat: check permission first.
  useEffect(() => {
    const onCall = (e: Event) => {
      const { conversationId, name } = (e as CustomEvent<{ conversationId: string; name: string }>).detail;
      if (activeRef.current) {
        toast.error(t('alreadyOnCall'));
        return;
      }
      setAsking({ conversationId, name, state: 'checking' });
      void (async () => {
        const res = await fetch(`/api/calls/permission?conversationId=${conversationId}`).catch(() => null);
        const body = (await res?.json().catch(() => ({}))) as { canCall?: boolean; canAsk?: boolean; windowOpen?: boolean; message?: string };
        if (!res?.ok) {
          setAsking(null);
          toast.error(body?.message ?? t('error'));
          return;
        }
        if (body.canCall) {
          setAsking(null);
          await placeCall(conversationId, name);
          return;
        }
        setAsking({
          conversationId,
          name,
          state: !body.canAsk ? 'not_allowed' : body.windowOpen ? 'need_permission' : 'window_closed',
        });
      })();
    };
    window.addEventListener('metawox:call', onCall);
    return () => window.removeEventListener('metawox:call', onCall);
  }, [placeCall, t]);

  async function askPermission() {
    if (!asking) return;
    setAsking({ ...asking, state: 'asking' });
    const res = await fetch('/api/calls/permission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: asking.conversationId }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { message?: string };
    if (!res?.ok) {
      setAsking({ ...asking, state: 'need_permission' });
      toast.error(body?.message ?? t('error'));
      return;
    }
    setAsking({ ...asking, state: 'asked' });
  }

  if (!canCall) return null;

  const name = (c: { customer_name: string | null; customer_number: string | null }) =>
    c.customer_name || (c.customer_number ? `+${c.customer_number}` : t('unknownCaller'));
  const elapsed = active?.started_at ? Math.max(0, Math.floor((now - new Date(active.started_at).getTime()) / 1000)) : 0;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {incoming && (
        <div role="alertdialog" aria-label={t('incomingTitle')} className="pointer-events-auto rounded-xl border border-border bg-popover p-4 shadow-lg">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <PhoneIncoming className="h-5 w-5 animate-pulse" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{t('incomingTitle')}</p>
              <p className="truncate font-medium text-foreground">{name(incoming)}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1 bg-emerald-600 hover:bg-emerald-600/90" disabled={busy} onClick={() => void answer(incoming)}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Phone className="mr-1.5 h-4 w-4" />}
              {t('answer')}
            </Button>
            <Button variant="outline" className="flex-1 text-destructive" disabled={busy} onClick={() => void decline(incoming)}>
              <PhoneOff className="mr-1.5 h-4 w-4" /> {t('decline')}
            </Button>
          </div>
          {ringing.length > 1 && <p className="mt-2 text-xs text-muted-foreground">{t('moreWaiting', { count: ringing.length - 1 })}</p>}
        </div>
      )}

      {active && (
        <div className="pointer-events-auto rounded-xl border border-border bg-popover p-4 shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {active.status === 'in_progress'
                  ? formatCallDuration(elapsed)
                  : active.direction === 'outbound' && active.status === 'ringing'
                    ? t('calling')
                    : t('connecting')}
              </p>
              <p className="truncate font-medium text-foreground">{name(active)}</p>
              {active.conversation_id && (
                <Link href={`/inbox?c=${active.conversation_id}`} className="text-xs text-muted-foreground underline underline-offset-2">
                  {t('openChat')}
                </Link>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                variant="outline"
                aria-label={muted ? t('unmute') : t('mute')}
                onClick={() => {
                  sessionRef.current?.setMuted(!muted);
                  setMuted(!muted);
                }}
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </Button>
              <Button size="sm" className="bg-destructive text-white hover:bg-destructive/90" aria-label={t('hangUp')} onClick={() => void hangUp()}>
                <PhoneOff className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {asking && !active && (
        <div className="pointer-events-auto rounded-xl border border-border bg-popover p-4 shadow-lg">
          <p className="font-medium text-foreground">{t('callName', { name: asking.name })}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {asking.state === 'checking' && t('checking')}
            {asking.state === 'need_permission' && t('needPermission')}
            {asking.state === 'window_closed' && t('windowClosed')}
            {asking.state === 'not_allowed' && t('notAllowed')}
            {asking.state === 'asking' && t('asking')}
            {asking.state === 'asked' && t('asked')}
          </p>
          <div className="mt-3 flex gap-2">
            {(asking.state === 'need_permission' || asking.state === 'asking') && (
              <Button size="sm" disabled={asking.state === 'asking'} onClick={() => void askPermission()}>
                {asking.state === 'asking' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                {t('askPermission')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
              {t('close')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Call on WhatsApp" button for a chat header. */
export function CallButton({ conversationId, name, hasPhone }: { conversationId: string; name: string; hasPhone: boolean }) {
  const t = useTranslations('Calls');
  const canCall = useCan('send-messages');
  if (!canCall || !hasPhone) return null;
  return (
    <button
      type="button"
      onClick={() => requestCall(conversationId, name)}
      aria-label={t('callOnWhatsApp')}
      title={t('callOnWhatsApp')}
      className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Phone className="h-4 w-4" />
    </button>
  );
}
