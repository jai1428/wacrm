"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy } from "lucide-react";
import { SNIPPET_LANGUAGES, type SnippetLanguage } from "@/lib/developers/snippets";

// One language choice shared by every code panel on the page, kept in
// this browser between visits (a convenience only; storage can fail).
const STORAGE_KEY = "metawox-dev-lang";
const listeners = new Set<() => void>();
let current: SnippetLanguage = "curl";
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (SNIPPET_LANGUAGES.some((l) => l.id === saved)) current = saved as SnippetLanguage;
  } catch {
    /* storage unavailable */
  }
}

function setLanguage(lang: SnippetLanguage) {
  current = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}

function useLanguage(): SnippetLanguage {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => {
      load();
      return current;
    },
    () => "curl"
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined);
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      aria-label={copied ? "Copied" : `Copy ${label}`}
    >
      {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function Pre({ code }: { code: string }) {
  return (
    <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-slate-100">
      <code>{code}</code>
    </pre>
  );
}

/** A code example in curl, Node.js, Python and PHP, with one shared language choice. */
export function CodeTabs({ snippets, title }: { snippets: Record<SnippetLanguage, string>; title?: string }) {
  const lang = useLanguage();
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2 py-1.5">
        <div role="tablist" aria-label={title ?? "Language"} className="flex gap-0.5">
          {SNIPPET_LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={lang === l.id}
              onClick={() => setLanguage(l.id)}
              className={`h-7 rounded-md px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                lang === l.id ? "bg-white/10 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
        <CopyButton text={snippets[lang]} label={`${title ?? "code"} example`} />
      </div>
      <Pre code={snippets[lang]} />
    </div>
  );
}

/** A single block of code or JSON with a copy button. */
export function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <CopyButton text={code} label={label} />
      </div>
      <Pre code={code} />
    </div>
  );
}
