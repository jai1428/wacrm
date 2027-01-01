"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { leadTemperature } from "@/lib/ai/assist";

interface Brief {
  intent: string;
  sentiment: "positive" | "neutral" | "negative";
  score: number;
  summary: string[];
  nextStep: string | null;
  language: string | null;
  createdAt: string;
}

interface State {
  brief: Brief | null;
  newMessages: number;
  totalMessages: number;
  autoBrief: boolean;
  autoBriefMinMessages: number;
}

const INTENT_KEYS: Record<string, string> = {
  "Sales enquiry": "sales",
  Pricing: "pricing",
  "Booking or appointment": "booking",
  "Order or delivery": "order",
  "Payment or billing": "payment",
  "Support or how-to": "support",
  Complaint: "complaint",
  Feedback: "feedback",
  Spam: "spam",
  Other: "other",
};

const TEMP_STYLE = {
  hot: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
  warm: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  cold: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400",
} as const;

// Whether this workspace has AI set up, remembered for the session.
let aiReadyCache: Promise<boolean> | null = null;
function aiReady(): Promise<boolean> {
  if (!aiReadyCache) {
    aiReadyCache = fetch("/api/ai/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => Boolean(d?.configured))
      .catch(() => false);
  }
  return aiReadyCache;
}

/** AI brief of the open chat in the contact sidebar (roadmap #62): lead score, what they want, next step. */
export function ChatBrief({ conversationId }: { conversationId: string | null }) {
  const t = useTranslations("AiAssist");
  const format = useFormatter();
  const [ready, setReady] = useState<boolean | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [running, setRunning] = useState(false);
  const autoTried = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    aiReady().then((ok) => alive && setReady(ok));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback(
    async (id: string, quiet = false) => {
      setRunning(true);
      try {
        const res = await fetch("/api/ai/assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation_id: id, action: "brief" }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!quiet) toast.error(typeof data.error === "string" ? data.error : t("briefFailed"));
          return;
        }
        setState((prev) => (prev ? { ...prev, brief: data.brief as Brief, newMessages: 0 } : prev));
      } catch {
        if (!quiet) toast.error(t("briefFailed"));
      } finally {
        setRunning(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (!ready || !conversationId) return;
    let alive = true;
    setState(null);
    fetch(`/api/ai/assist?conversation_id=${encodeURIComponent(conversationId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: State | null) => {
        if (!alive || !d) return;
        setState(d);
        // Catch-up: brief long chats on open when the workspace turned it on,
        // once per chat per visit, and only when the last brief is missing or
        // clearly out of date.
        const stale = !d.brief || d.newMessages >= 5;
        if (d.autoBrief && stale && d.totalMessages >= d.autoBriefMinMessages && autoTried.current !== conversationId) {
          autoTried.current = conversationId;
          void run(conversationId, true);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ready, conversationId, run]);

  if (!ready || !conversationId) return null;

  const brief = state?.brief ?? null;
  const temp = brief ? leadTemperature(brief.score) : null;
  const canRun = (state?.totalMessages ?? 0) >= 2;

  return (
    <div className="rounded-lg border border-border bg-background/60 p-3">
      <div className="flex items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
        <span className="flex-1 text-xs font-medium text-foreground">{t("briefTitle")}</span>
        {brief && (
          <button
            type="button"
            onClick={() => void run(conversationId)}
            disabled={running}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            title={t("refresh")}
          >
            {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            <span className="sr-only sm:not-sr-only">{t("refresh")}</span>
          </button>
        )}
      </div>

      {!state ? (
        <div className="mt-2 h-10 animate-pulse rounded bg-muted/60" />
      ) : !brief ? (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted-foreground">{t("briefEmpty")}</p>
          <button
            type="button"
            onClick={() => void run(conversationId)}
            disabled={running || !canRun}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {running ? t("briefing") : t("briefMe")}
          </button>
          {!canRun && <p className="text-[11px] text-muted-foreground">{t("tooShort")}</p>}
        </div>
      ) : (
        <div className={cn("mt-2 space-y-2", running && "opacity-60")}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums", TEMP_STYLE[temp!])}
              title={t("scoreHint")}
            >
              {t("score", { score: brief.score })} · {t(`temp.${temp}`)}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
              {t(`intent.${INTENT_KEYS[brief.intent] ?? "other"}`)}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
              {t(`sentiment.${brief.sentiment}`)}
            </span>
          </div>
          {brief.summary.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-foreground">
              {brief.summary.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {brief.nextStep && (
            <p className="rounded-md bg-primary/5 px-2 py-1.5 text-xs text-foreground">
              <span className="font-medium text-primary">{t("nextStep")} </span>
              {brief.nextStep}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            {t("updated", { when: format.relativeTime(new Date(brief.createdAt)) })}
            {brief.language ? ` · ${t("speaks", { language: brief.language })}` : ""}
            {state.newMessages > 0 ? ` · ${t("newSince", { count: state.newMessages })}` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
