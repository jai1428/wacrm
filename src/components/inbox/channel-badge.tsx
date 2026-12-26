// Small channel marker for Instagram threads (roadmap #35). WhatsApp is
// the default channel, so only Instagram threads carry a badge.

import { cn } from "@/lib/utils";

export function InstagramGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

/** Corner badge for an avatar. */
export function ChannelAvatarBadge({ channel, label }: { channel?: string | null; label: string }) {
  if (channel !== "instagram") return null;
  return (
    <span
      className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#d62976] text-white ring-2 ring-background"
      title={label}
    >
      <InstagramGlyph className="h-2.5 w-2.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Inline pill, e.g. in the thread header. */
export function ChannelPill({ channel, label, className }: { channel?: string | null; label: string; className?: string }) {
  if (channel !== "instagram") return null;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-[#d62976]/10 px-2 py-0.5 text-[11px] font-medium text-[#b0205f] dark:text-[#ff7ab8]", className)}>
      <InstagramGlyph className="h-3 w-3" />
      {label}
    </span>
  );
}
