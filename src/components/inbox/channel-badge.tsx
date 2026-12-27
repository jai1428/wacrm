// Small channel markers for Instagram (roadmap #35) and Messenger threads.
// WhatsApp is the default channel, so its threads carry no badge.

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

/** Messenger's speech bubble with a lightning bolt. */
export function MessengerGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3C7 3 3 6.7 3 11.3c0 2.5 1.2 4.7 3 6.2V21l3.1-1.7c.9.3 1.9.4 2.9.4 5 0 9-3.7 9-8.4S17 3 12 3Z" />
      <path d="m7.5 13.5 3-3.2 2.2 2 3.8-3.8-3 3.2-2.2-2Z" />
    </svg>
  );
}

const STYLES: Record<string, { bg: string; pill: string; Glyph: typeof InstagramGlyph }> = {
  instagram: { bg: "bg-[#d62976]", pill: "bg-[#d62976]/10 text-[#b0205f] dark:text-[#ff7ab8]", Glyph: InstagramGlyph },
  messenger: { bg: "bg-[#0866ff]", pill: "bg-[#0866ff]/10 text-[#0650c9] dark:text-[#6ea3ff]", Glyph: MessengerGlyph },
};

/** Corner badge for an avatar. */
export function ChannelAvatarBadge({ channel, label }: { channel?: string | null; label: string }) {
  const style = channel ? STYLES[channel] : undefined;
  if (!style) return null;
  const Glyph = style.Glyph;
  return (
    <span
      className={cn("absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full text-white ring-2 ring-background", style.bg)}
      title={label}
    >
      <Glyph className="h-2.5 w-2.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Inline pill, e.g. in the thread header. */
export function ChannelPill({ channel, label, className }: { channel?: string | null; label: string; className?: string }) {
  const style = channel ? STYLES[channel] : undefined;
  if (!style) return null;
  const Glyph = style.Glyph;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", style.pill, className)}>
      <Glyph className="h-3 w-3" />
      {label}
    </span>
  );
}
