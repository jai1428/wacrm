"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { applyInboxFilter, pinnedFirst, type InboxFilter } from "@/lib/inbox/inbox-filters";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationStatus, Tag } from "@/types";
import { Search, ChevronDown, X, SquarePen, Pin, BookmarkPlus, MessageCircle, Layers } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChannelAvatarBadge, InstagramGlyph, MessengerGlyph } from "@/components/inbox/channel-badge";
import { GatedButton } from "@/components/ui/gated-button";
import { useCan } from "@/hooks/use-can";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  initialFilter?: InboxFilter;
  onNewConversation?: () => void;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: "bg-primary",
  pending: "bg-amber-500",
  closed: "bg-muted-foreground",
};


export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  initialFilter = "all",
  onNewConversation,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  const tv = useTranslations("More.views");
  const tGate = useTranslations("GatedButton");
  const canSend = useCan("send-messages");
  
  const label = useCallback(
    (key: string, fallback: string) => (t.has(key) ? t(key) : fallback),
    [t],
  );
  // Source chips appear once the workspace has a thread from a channel
  // other than WhatsApp (Instagram #35, Messenger).
  const hasInstagram = conversations.some((c) => c.channel === "instagram");
  const hasMessenger = conversations.some((c) => c.channel === "messenger");
  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(() => [
    { label: t("filterAll"), value: "all" },
    { label: label("filterMine", "Assigned to me"), value: "mine" },
    { label: label("filterPinned", "Pinned"), value: "pinned" },
    { label: label("filterMentions", "Mentions"), value: "mentions" },
    { label: t("filterUnread"), value: "unread" },
    { label: t("filterWaiting"), value: "waiting" },
    { label: t("filterUnassigned"), value: "unassigned" },
    { label: t("filterExpiring"), value: "expiring" },
    { label: t("filterOpen"), value: "open" },
    { label: t("filterPending"), value: "pending" },
    { label: t("filterClosed"), value: "closed" },
  ], [t, label]);

  const [search, setSearch] = useState("");
  const channelFromUrl =
    initialFilter === "whatsapp" || initialFilter === "instagram" || initialFilter === "messenger" ? initialFilter : null;
  const [filter, setFilter] = useState<InboxFilter>(channelFromUrl ? "all" : initialFilter);
  // Which channel's chats to show; combines with the status filter above.
  const [source, setSource] = useState<"all" | "whatsapp" | "instagram" | "messenger">(channelFromUrl ?? "all");
  const [now, setNow] = useState(() => Date.now());
  type SourceValue = "all" | "whatsapp" | "instagram" | "messenger";
  const unreadIn = (value: SourceValue) =>
    conversations.filter((c) => c.unread_count > 0 && (value === "all" || (c.channel ?? "whatsapp") === value)).length;
  const sourceOptions: { value: SourceValue; label: string; unread: number }[] = [
    { value: "all", label: t("sourceAll"), unread: unreadIn("all") },
    { value: "whatsapp", label: t("filterWhatsApp"), unread: unreadIn("whatsapp") },
  ];
  if (hasInstagram || source === "instagram") {
    sourceOptions.push({ value: "instagram", label: t("filterInstagram"), unread: unreadIn("instagram") });
  }
  if (hasMessenger || source === "messenger") {
    sourceOptions.push({ value: "messenger", label: t("filterMessenger"), unread: unreadIn("messenger") });
  }
  const activeSource = sourceOptions.find((o) => o.value === source) ?? sourceOptions[0];

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [loading, setLoading] = useState(true);
  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const { user, accountId } = useAuth();
  const userId = user?.id ?? null;
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const [mentionedIds, setMentionedIds] = useState<Set<string>>(() => new Set());
  const [views, setViews] = useState<SavedView[]>([]);
  const [namingView, setNamingView] = useState(false);
  const [viewName, setViewName] = useState("");

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      onConversationsLoadedRef.current(normalizeConversations(data ?? []));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  // This teammate's pins, mentions (last 30 days) and saved views.
  useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const [pins, mentions, saved] = await Promise.all([
        supabase.from("conversation_pins").select("conversation_id").eq("user_id", userId),
        supabase
          .from("notifications")
          .select("conversation_id")
          .eq("user_id", userId)
          .eq("type", "mention")
          .gte("created_at", since)
          .not("conversation_id", "is", null),
        supabase.from("inbox_views").select("id, name, config").eq("user_id", userId).order("created_at"),
      ]);
      if (cancelled) return;
      setPinnedIds(new Set((pins.data ?? []).map((r) => r.conversation_id as string)));
      setMentionedIds(new Set((mentions.data ?? []).map((r) => r.conversation_id as string)));
      setViews((saved.data ?? []) as SavedView[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, resyncToken]);

  const togglePin = useCallback(
    async (conv: Conversation) => {
      if (!userId || !accountId) return;
      const supabase = createClient();
      const pinned = pinnedIds.has(conv.id);
      setPinnedIds((prev) => {
        const next = new Set(prev);
        if (pinned) next.delete(conv.id);
        else next.add(conv.id);
        return next;
      });
      const { error } = pinned
        ? await supabase.from("conversation_pins").delete().eq("user_id", userId).eq("conversation_id", conv.id)
        : await supabase
            .from("conversation_pins")
            .insert({ user_id: userId, conversation_id: conv.id, account_id: accountId });
      if (error) {
        toast.error(pinned ? "Couldn't unpin this chat." : "Couldn't pin this chat.");
        setPinnedIds((prev) => {
          const next = new Set(prev);
          if (pinned) next.add(conv.id);
          else next.delete(conv.id);
          return next;
        });
      }
    },
    [userId, accountId, pinnedIds],
  );

  const applyView = useCallback((view: SavedView) => {
    const c = view.config ?? {};
    setFilter(c.filter ?? "all");
    setSelectedTagIds(Array.isArray(c.tagIds) ? c.tagIds : []);
    setSelectedCompany(c.company ?? null);
    setSearch(c.search ?? "");
  }, []);

  const saveView = useCallback(async () => {
    const name = viewName.trim();
    if (!name || !userId || !accountId) return;
    const config: SavedViewConfig = {
      filter,
      tagIds: selectedTagIds,
      company: selectedCompany,
      search: search.trim(),
    };
    const { data, error } = await createClient()
      .from("inbox_views")
      .insert({ user_id: userId, account_id: accountId, name, config })
      .select("id, name, config")
      .single();
    if (error || !data) {
      toast.error(tv("saveFailed"));
      return;
    }
    setViews((v) => [...v, data as SavedView]);
    setNamingView(false);
    setViewName("");
    toast.success(tv("saved", { name }));
  }, [viewName, userId, accountId, filter, selectedTagIds, selectedCompany, search, tv]);

  const deleteView = useCallback(async (id: string) => {
    const { error } = await createClient().from("inbox_views").delete().eq("id", id);
    if (error) {
      toast.error(tv("deleteFailed"));
      return;
    }
    setViews((v) => v.filter((x) => x.id !== id));
  }, [tv]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) setTags(data as Tag[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const filtered = useMemo(() => {
    let result = applyInboxFilter(conversations, filter, now, { userId, pinnedIds, mentionedIds });
    if (source !== "all") result = applyInboxFilter(result, source, now, { userId, pinnedIds, mentionedIds });

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const handle = c.contact?.instagram_username?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || handle.includes(q) || lastMsg.includes(q);
      });
    }

    return filter === "waiting" || filter === "expiring" ? result : pinnedFirst(result, pinnedIds);
  }, [conversations, filter, source, now, search, selectedTagIds, selectedCompany, userId, pinnedIds, mentionedIds]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedCompany !== null;
  const canSaveView = filter !== "all" || hasContactFilters || search.trim() !== "";

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  const activeFilter = FILTER_OPTIONS.find((o) => o.value === filter);

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full flex-col border-r border-border bg-card lg:w-80">
      {/* Search + Filter */}
      <div className="space-y-2 border-b border-border p-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={handleSearchChange}
              placeholder={t("searchPlaceholder")}
              className="border-border bg-muted pl-9 text-sm text-foreground placeholder-muted-foreground focus:border-primary/50"
            />
          </div>
          {onNewConversation && (
            <GatedButton
              variant="outline"
              size="icon"
              canAct={canSend}
              gateReason={tGate("reasons.sendMessages")}
              title={t("newMessage")}
              aria-label={t("newMessage")}
              onClick={onNewConversation}
              className="shrink-0"
            >
              <SquarePen className="h-4 w-4" />
            </GatedButton>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(hasInstagram || hasMessenger || source !== "all") && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t("sourceLabel")}
                className={cn(
                  "inline-flex h-7 items-center justify-center gap-1.5 rounded-md border px-2 text-xs hover:bg-muted",
                  source === "all" ? "border-border text-muted-foreground hover:text-foreground" : "border-primary/40 bg-primary/10 font-medium text-primary"
                )}
              >
                <SourceIcon value={source} />
                {activeSource.label}
                {activeSource.unread > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {activeSource.unread}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="border-border bg-popover">
                {sourceOptions.map((opt) => (
                  <DropdownMenuItem
                    key={opt.value}
                    onClick={() => setSource(opt.value)}
                    className={cn("gap-2 text-sm", source === opt.value ? "text-primary" : "text-popover-foreground")}
                  >
                    <SourceIcon value={opt.value} />
                    <span className="flex-1">{opt.label}</span>
                    {opt.unread > 0 && (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                        {opt.unread}
                      </span>
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted">
                {activeFilter?.label ?? t("filterAll")}
                <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              {FILTER_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "text-sm",
                    filter === opt.value
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("tags")}
                {selectedTagIds.length > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {selectedTagIds.length}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex max-w-40 items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedCompany
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {(views.length > 0 || canSaveView) && (
          <div className="flex flex-wrap items-center gap-1" aria-label={tv("label")}>
            {views.map((v) => (
              <span key={v.id} className="inline-flex items-center rounded-full border border-border text-[11px]">
                <button
                  type="button"
                  onClick={() => applyView(v)}
                  className="max-w-28 truncate py-0.5 pl-2 pr-1 text-foreground hover:text-primary"
                  title={tv("show", { name: v.name })}
                >
                  {v.name}
                </button>
                <button
                  type="button"
                  onClick={() => deleteView(v.id)}
                  aria-label={tv("delete", { name: v.name })}
                  className="py-0.5 pl-0.5 pr-1.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {canSaveView &&
              (namingView ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveView();
                  }}
                  className="flex items-center gap-1"
                >
                  <Input
                    autoFocus
                    value={viewName}
                    onChange={(e) => setViewName(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setNamingView(false)}
                    placeholder={tv("namePlaceholder")}
                    maxLength={40}
                    aria-label={tv("nameLabel")}
                    className="h-6 w-32 px-2 text-[11px]"
                  />
                  <button type="submit" className="px-1 text-[11px] text-primary disabled:opacity-50" disabled={!viewName.trim()}>
                    {tv("save")}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setNamingView(true)}
                  className="inline-flex items-center gap-1 px-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <BookmarkPlus className="h-3 w-3" />
                  {tv("saveView")}
                </button>
              ))}
          </div>
        )}

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{t("noConversations")}</p>
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                onSelect={handleSelect}
                pinned={pinnedIds.has(conv.id)}
                onTogglePin={userId ? togglePin : undefined}
                t={t}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

interface SavedViewConfig {
  filter?: InboxFilter;
  tagIds?: string[];
  company?: string | null;
  search?: string;
}

interface SavedView {
  id: string;
  name: string;
  config: SavedViewConfig;
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  pinned?: boolean;
  onTogglePin?: (conversation: Conversation) => void;
  t: ReturnType<typeof useTranslations>;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  pinned = false,
  onTogglePin,
  t,
}: ConversationItemProps) {
  const dateLocale = getDateLocale(useLocale());
  const contact = conversation.contact;
  const displayName =
    contact?.name || contact?.phone || (contact?.instagram_username ? `@${contact.instagram_username}` : "") || t("unknown");
  const initials = displayName.charAt(0).toUpperCase();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeAgo = conversation.last_message_at
    ? formatDistanceToNow(new Date(conversation.last_message_at), {
        locale: dateLocale,
        addSuffix: false,
      })
    : "";

  return (
    <div className="group relative">
    <button
      onClick={handleClick}
      className={cn(
        "flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/50",
        onTogglePin && "pr-9",
        isActive && "border-l-2 border-primary bg-muted/70"
      )}
    >
      {/* Avatar */}
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          initials
        )}
        <ChannelAvatarBadge
          channel={conversation.channel}
          label={conversation.channel === "messenger" ? t("channelMessenger") : t.has("channelInstagram") ? t("channelInstagram") : "Instagram"}
        />
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {displayName}
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-muted-foreground">
            {conversation.last_message_text || t("noMessagesYet")}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {conversation.unread_count > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {conversation.unread_count}
              </span>
            )}
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                STATUS_COLORS[conversation.status]
              )}
              title={conversation.status}
            />
          </div>
        </div>
      </div>
    </button>
    {onTogglePin && (
      <button
        type="button"
        onClick={() => onTogglePin(conversation)}
        aria-pressed={pinned}
        aria-label={pinned ? `Unpin chat with ${displayName}` : `Pin chat with ${displayName}`}
        title={pinned ? "Unpin" : "Pin to top"}
        className={cn(
          "absolute right-2 top-2.5 rounded p-1 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          pinned
            ? "text-primary opacity-100"
            : "text-muted-foreground hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100",
        )}
      >
        <Pin className={cn("h-3.5 w-3.5", pinned && "fill-current")} />
      </button>
    )}
    </div>
  );
}

function SourceIcon({ value }: { value: "all" | "whatsapp" | "instagram" | "messenger" }) {
  if (value === "instagram") return <InstagramGlyph className="h-3 w-3" />;
  if (value === "messenger") return <MessengerGlyph className="h-3 w-3" />;
  if (value === "whatsapp") return <MessageCircle className="h-3 w-3" />;
  return <Layers className="h-3 w-3" />;
}
