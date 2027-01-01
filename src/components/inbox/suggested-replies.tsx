"use client";

import { Sparkles, X, CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";

export interface SuggestedReply {
  label: string;
  text: string;
}

export interface SuggestionsState {
  replies: SuggestedReply[];
  unsure: boolean;
  language: string | null;
}

const KINDS = ["kindAnswer", "kindAsk", "kindNext"] as const;

/** Three AI replies above the composer (roadmap #62). Tapping one puts it in the message box to edit and send. */
export function SuggestedReplies({
  suggestions,
  onPick,
  onClose,
}: {
  suggestions: SuggestionsState;
  onPick: (text: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("AiAssist");
  return (
    <div className="mb-2 rounded-xl border border-primary/25 bg-primary/5 p-2">
      <div className="mb-1.5 flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
        <span className="flex-1">
          {suggestions.language ? t("suggestTitleLang", { language: suggestions.language }) : t("suggestTitle")}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 hover:bg-muted hover:text-foreground"
          aria-label={t("close")}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {suggestions.unsure && (
        <p className="mb-1.5 flex items-start gap-1.5 px-1 text-xs text-amber-600 dark:text-amber-400">
          <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t("unsure")}
        </p>
      )}
      <div className="grid gap-1.5 sm:grid-cols-3">
        {suggestions.replies.map((r, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onPick(r.text)}
            className="rounded-lg border border-border bg-background px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {(suggestions.replies.length === 3 || r.label) && (
              <span className="mb-0.5 block text-[11px] font-medium text-primary">
                {suggestions.replies.length === 3 ? t(KINDS[i]) : r.label}
              </span>
            )}
            <span className="line-clamp-4 whitespace-pre-wrap">{r.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
