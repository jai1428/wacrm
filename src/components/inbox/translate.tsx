'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Languages, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { createClient } from '@/lib/supabase/client';
import {
  CHAT_LANGUAGES,
  DEFAULT_TRANSLATE_SETTINGS,
  languageName,
  parseSettings,
  TRANSLATE_SETTINGS_KEY,
  type TranslateSettings,
} from '@/lib/translate/core';
import { cn } from '@/lib/utils';
import type { Message } from '@/types';

const CHANGE_EVENT = 'metawox-chat-translate-change';

function subscribe(cb: () => void): () => void {
  window.addEventListener('storage', cb);
  window.addEventListener(CHANGE_EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(CHANGE_EVENT, cb);
  };
}

let lastRaw: string | null | undefined;
let lastValue: TranslateSettings = DEFAULT_TRANSLATE_SETTINGS;
function read(): TranslateSettings {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(TRANSLATE_SETTINGS_KEY);
  } catch {
    raw = null;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastValue = parseSettings(raw);
  }
  return lastValue;
}

/** This device's translation settings (language the teammate reads, auto on/off). */
export function useTranslateSettings(): TranslateSettings {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_TRANSLATE_SETTINGS);
}

export function saveTranslateSettings(s: TranslateSettings): void {
  try {
    localStorage.setItem(TRANSLATE_SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

async function translate(body: Record<string, unknown>): Promise<{ text: string; source: string | null }> {
  const res = await fetch('/api/ai/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => ({}))) as { text?: string; source?: string | null; error?: string };
  if (!res.ok || !j.text) throw new Error(j.error ?? 'Translation failed.');
  return { text: j.text, source: j.source ?? null };
}

// One auto-translation failure (no AI set up, empty wallet) shouldn't toast for every message.
let autoErrorShown = false;

/**
 * Under a customer's text message: a "Translate" link, or the translation
 * itself when automatic translation is on.
 */
export function MessageTranslation({ message }: { message: Message }) {
  const settings = useTranslateSettings();
  const [state, setState] = useState<{ text: string; source: string | null; lang: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const tried = useRef<string | null>(null);
  const text = (message.content_text ?? '').trim();
  const eligible = message.sender_type === 'customer' && text.length > 1 && !/^[\p{P}\p{S}\p{N}\s]+$/u.test(text);

  const run = useCallback(
    async (quiet: boolean) => {
      setBusy(true);
      try {
        const r = await translate({ message_id: message.id, target: settings.language });
        setState({ ...r, lang: settings.language });
        setHidden(false);
      } catch (e) {
        if (!quiet) toast.error(e instanceof Error ? e.message : 'Translation failed.');
        else if (!autoErrorShown) {
          autoErrorShown = true;
          toast.error(`Automatic translation stopped: ${e instanceof Error ? e.message : 'failed'}`);
        }
      } finally {
        setBusy(false);
      }
    },
    [message.id, settings.language],
  );

  useEffect(() => {
    if (!eligible || !settings.auto || autoErrorShown) return;
    const key = `${message.id}:${settings.language}`;
    if (tried.current === key) return;
    tried.current = key;
    void (async () => {
      await run(true);
    })();
  }, [eligible, settings.auto, settings.language, message.id, run]);

  if (!eligible) return null;
  const current = state && state.lang === settings.language ? state : null;
  // Already in my language: nothing to show.
  if (current && (current.source === settings.language || current.text === text)) return null;

  return (
    <div className="mt-1.5 border-t border-foreground/10 pt-1.5">
      {current && !hidden ? (
        <>
          <p className="whitespace-pre-wrap break-words text-sm">{current.text}</p>
          <button type="button" className="mt-0.5 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setHidden(true)}>
            Translated{current.source ? ` from ${languageName(current.source)}` : ''} · Hide
          </button>
        </>
      ) : (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-60"
          disabled={busy}
          onClick={() => (current ? setHidden(false) : run(false))}
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Languages className="h-3 w-3" aria-hidden />}
          {busy ? 'Translating…' : `Translate to ${languageName(settings.language)}`}
        </button>
      )}
    </div>
  );
}

/** Searchable language list. */
function LanguageList({ value, onPick, suggested }: { value: string | null; onPick: (code: string) => void; suggested?: string | null }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const list = CHAT_LANGUAGES.filter((l) => !query || l.name.toLowerCase().includes(query) || l.native.toLowerCase().includes(query));
  const ordered = suggested ? [...list.filter((l) => l.code === suggested), ...list.filter((l) => l.code !== suggested)] : list;
  return (
    <div className="flex max-h-80 flex-col">
      <div className="relative border-b border-border p-2">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search languages"
          aria-label="Search languages"
          className="h-8 w-full rounded-md border border-input bg-background pl-7 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <ul className="overflow-y-auto py-1" role="listbox" aria-label="Languages">
        {ordered.map((l) => (
          <li key={l.code}>
            <button
              type="button"
              role="option"
              aria-selected={value === l.code}
              onClick={() => onPick(l.code)}
              className={cn('flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted', value === l.code && 'font-medium')}
            >
              <span>
                {l.name}
                {l.native !== l.name && <span className="ml-1.5 text-xs text-muted-foreground">{l.native}</span>}
                {suggested === l.code && <span className="ml-1.5 text-xs text-primary">Customer&apos;s language</span>}
              </span>
              {value === l.code && <Check className="h-3.5 w-3.5 text-primary" aria-hidden />}
            </button>
          </li>
        ))}
        {ordered.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No language matches.</li>}
      </ul>
    </div>
  );
}

/**
 * Composer button: translates what the teammate typed into the
 * customer's language (detected from their messages) or any language.
 */
export function ComposerTranslateButton({
  conversationId,
  text,
  disabled,
  onTranslated,
}: {
  conversationId: string;
  text: string;
  disabled?: boolean;
  onTranslated: (translated: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customerLang, setCustomerLang] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      const { data } = await createClient()
        .from('message_translations')
        .select('source_language, messages!inner(conversation_id)')
        .eq('messages.conversation_id', conversationId)
        .not('source_language', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1);
      if (!cancelled) setCustomerLang((data?.[0]?.source_language as string | undefined) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, conversationId]);

  async function pick(code: string) {
    setOpen(false);
    const original = text.trim();
    if (!original) {
      toast.error('Type your reply first, then translate it.');
      return;
    }
    setBusy(true);
    try {
      const r = await translate({ text: original, target: code });
      onTranslated(r.text);
      toast.success(`Translated to ${languageName(code)}. Check it, then send.`, {
        action: { label: 'Undo', onClick: () => onTranslated(original) },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Translation failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled || busy}
        title="Translate your reply"
        aria-label="Translate your reply"
        render={<Button variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0 text-muted-foreground hover:text-primary" />}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" />}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <p className="border-b border-border px-3 py-2 text-xs text-muted-foreground">Translate your reply into</p>
        <LanguageList value={null} suggested={customerLang} onPick={pick} />
      </PopoverContent>
    </Popover>
  );
}

/** Settings → Your profile: language for chat translation on this device. */
export function ChatTranslationSettings({ className }: { className?: string }) {
  const settings = useTranslateSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('space-y-3 rounded-lg border border-border p-4', className)}>
      <div>
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Languages className="h-4 w-4 text-primary" aria-hidden />
          Chat translation
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Customers can write in any of WhatsApp&apos;s languages. Their messages are translated into your language, and the translate button in the
          message box turns your reply into theirs. Uses your workspace&apos;s AI, charged like other AI features. Saved on this device.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-foreground">I read</span>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button variant="outline" size="sm" />}>{languageName(settings.language)}</PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <LanguageList
              value={settings.language}
              onPick={(code) => {
                saveTranslateSettings({ ...settings, language: code });
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--primary)]"
            checked={settings.auto}
            onChange={(e) => saveTranslateSettings({ ...settings, auto: e.target.checked })}
          />
          Translate customer messages automatically
        </label>
      </div>
    </div>
  );
}
