"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { canSendMessages } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  Plus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { BlockContactButton } from "@/components/inbox/block-contact-button";
import { ChatBrief } from "@/components/inbox/chat-brief";
import { getDateLocale } from "@/i18n/date-locale";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import { InstagramGlyph, MessengerGlyph } from "@/components/inbox/channel-badge";
import { addContactTag, deleteContactTag } from "@/lib/contacts/tag-api";
import { fetchAccountMembers } from "@/lib/account/members";
import { LeadPanel, type LeadFields } from "@/components/leads/lead-panel";
import { RecordFieldsPanel } from "@/components/custom-fields/record-fields-panel";
import { useFieldDefs } from "@/components/custom-fields/use-field-defs";
import type { FieldDef } from "@/lib/custom-fields/field-types";
import { LeadHistory } from "@/components/leads/lead-history";
import { activeMentionQuery, insertMention, matchMembers, mentionedUserIds } from "@/lib/inbox/mentions";
import type { AccountMember } from "@/types";

interface ContactSidebarProps {
  contact: Contact | null;
  /** The open conversation, so a teammate @mentioned in a note can jump to it. */
  conversationId?: string | null;
}

export function ContactSidebar({ contact, conversationId = null }: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const tNotes = useTranslations("More.notes");
  const dateLocale = getDateLocale(useLocale());
  const tThread = useTranslations("Inbox.messageThread");

  const { accountId, accountRole } = useAuth();
  const canManageContactTags = accountRole ? canSendMessages(accountRole) : false;
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const { user } = useAuth();
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchAccountMembers().then((m) => {
      if (!cancelled) setMembers(m);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Lead fields saved here, layered over the contact the inbox passed in.
  const [leadPatch, setLeadPatch] = useState<{ id: string; patch: Partial<LeadFields> } | null>(null);
  const [historyKey, setHistoryKey] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  const mentionQuery = activeMentionQuery(newNote);
  const mentionOptions = mentionQuery === null ? [] : matchMembers(members, mentionQuery, user?.id);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, and tags in parallel
    const [dealsRes, notesRes, tagsRes, allTagsRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
      supabase.from("tags").select("*").order("name"),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (allTagsRes.data) setAllTags(allTagsRes.data as Tag[]);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  const handleToggleTag = useCallback(async (tagId: string) => {
    if (!contact || savingTags) return;
    const assignedTag = tags.find((tag) => tag.id === tagId);
    setSavingTags(true);
    try {
      if (assignedTag) await deleteContactTag(contact.id, tagId);
      else await addContactTag(contact.id, tagId);
      await fetchContactData();
    } catch (error) {
      console.error("Failed to update contact tags from inbox:", error);
      toast.error(
        error instanceof Error ? error.message : tSidebar("tagUpdateFailed"),
      );
    } finally {
      setSavingTags(false);
    }
  }, [contact, fetchContactData, savingTags, tags, tSidebar]);

  const handleCopyPhone = useCallback(async () => {
    // Copies whatever the row displays — a BSUID-only contact has no
    // phone number to copy, but its @username still identifies them.
    const handle = contact ? contactHandle(contact) : '';
    if (!handle) return;
    await navigator.clipboard.writeText(handle);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
      setHistoryKey((k) => k + 1);
      const mentioned = mentionedUserIds(data.note_text, members, user?.id);
      if (mentioned.length > 0) {
        const { data: count, error: mentionError } = await supabase.rpc("notify_mentions", {
          p_contact_id: contact.id,
          p_conversation_id: conversationId,
          p_user_ids: mentioned,
          p_note: data.note_text,
        });
        if (mentionError) toast.error(tNotes("notifyFailed"));
        else if (typeof count === "number" && count > 0)
          toast.success(tNotes("notified", { count }));
      }
    }
    setAddingNote(false);
  }, [contact, newNote, accountId, members, user?.id, conversationId, tNotes]);

  if (!contact) {
    return (
      <div className="flex h-full w-70 items-center justify-center border-l border-border bg-card">
        <p className="text-sm text-muted-foreground">{tThread("selectConversation")}</p>
      </div>
    );
  }

  const displayName = contact.name || contactHandle(contact);
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex h-full w-70 flex-col border-l border-border bg-card">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-semibold text-foreground">
              {contact.avatar_url ? (
                <img
                  src={contact.avatar_url}
                  alt={displayName}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-xs text-muted-foreground">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              style={{ cursor: "pointer" }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              {!contact.phone?.trim() && contact.instagram_id ? (
                <InstagramGlyph className="h-4 w-4 text-muted-foreground" />
              ) : !contact.phone?.trim() && contact.messenger_id ? (
                <MessengerGlyph className="h-4 w-4 text-muted-foreground" />
              ) : (
                <Phone className="h-4 w-4 text-muted-foreground" />
              )}
              <span className="flex-1 text-left">
                {contactHandle(contact)}
              </span>
              {copied ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
            </button>

            {contact.email && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
          </div>

          {/* AI brief of the open chat (roadmap #62) */}
          {conversationId && (
            <div className="mt-4">
              <ChatBrief conversationId={conversationId} />
            </div>
          )}

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Lead: disposition, follow-up, touched, source */}
          <LeadPanel
            compact
            contact={{ ...contact, ...(leadPatch?.id === contact.id ? leadPatch.patch : {}) }}
            onChange={(patch) => {
              setLeadPatch((prev) => ({ id: contact.id, patch: { ...(prev?.id === contact.id ? prev.patch : {}), ...patch } }));
              setHistoryKey((k) => k + 1);
            }}
          />

          {/* Custom lead details marked for the inbox */}
          <InboxDetails contactId={contact.id} />

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Tags */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <TagIcon className="h-3 w-3" />
                {tSidebar("tags")}
              </div>
              {canManageContactTags && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={savingTags}
                    style={{ cursor: savingTags ? "not-allowed" : "pointer" }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3" />
                    {tSidebar("addTags")}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 border-border bg-popover">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs text-muted-foreground">
                        {tSidebar("availableTags")}
                      </DropdownMenuLabel>
                      {allTags.length === 0 ? (
                        <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                          {tSidebar("noAvailableTags")}
                        </DropdownMenuItem>
                      ) : (
                        allTags.map((tag) => (
                          <DropdownMenuCheckboxItem
                            key={tag.id}
                            checked={tags.some((assigned) => assigned.id === tag.id)}
                            onCheckedChange={() => void handleToggleTag(tag.id)}
                            disabled={savingTags}
                            style={{ cursor: savingTags ? "default" : "pointer" }}
                            className="text-sm text-popover-foreground"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: tag.color }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noTags")}</p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    <span>{tag.name}</span>
                    {canManageContactTags && (
                      <button
                        type="button"
                        aria-label={tSidebar("removeTag", { tag: tag.name })}
                        title={tSidebar("removeTag", { tag: tag.name })}
                        onClick={() => void handleToggleTag(tag.id)}
                        disabled={savingTags}
                        style={{ cursor: savingTags ? "default" : "pointer" }}
                        className="rounded-full opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Active Deals */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <DollarSign className="h-3 w-3" />
              {tSidebar("deals")}
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noDeals")}</p>
              ) : (
                deals.map((deal) => (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {deal.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Notes */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <StickyNote className="h-3 w-3" />
              {tSidebar("notes")}
            </div>
            <div className="mt-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                <textarea
                  value={newNote}
                  onChange={(e) => {
                    setNewNote(e.target.value);
                    setMentionIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (mentionOptions.length === 0) return;
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      const step = e.key === "ArrowDown" ? 1 : -1;
                      setMentionIndex((i) => (i + step + mentionOptions.length) % mentionOptions.length);
                    } else if (e.key === "Enter" || e.key === "Tab") {
                      e.preventDefault();
                      const pick = mentionOptions[mentionIndex] ?? mentionOptions[0];
                      setNewNote((v) => insertMention(v, pick.full_name));
                    }
                  }}
                  placeholder={tSidebar("addNotePlaceholder")}
                  aria-describedby="note-mention-hint"
                  rows={2}
                  className="w-full resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
                />
                {mentionOptions.length > 0 && (
                  <ul
                    role="listbox"
                    aria-label={tNotes("mention")}
                    className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-border bg-popover py-1 shadow-md"
                  >
                    {mentionOptions.map((m, i) => (
                      <li key={m.user_id} role="option" aria-selected={i === mentionIndex}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setNewNote((v) => insertMention(v, m.full_name));
                          }}
                          className={cn(
                            "w-full truncate px-3 py-1.5 text-left text-xs",
                            i === mentionIndex ? "bg-muted text-foreground" : "text-popover-foreground hover:bg-muted",
                          )}
                        >
                          {m.full_name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p id="note-mention-hint" className="mt-1 text-[10px] text-muted-foreground">
                  Type @ and a teammate&apos;s name to notify them.
                </p>
                </div>
                <Button
                  size="sm"
                  className="h-auto bg-primary px-2 hover:bg-primary/90"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {note.note_text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {format(new Date(note.created_at), "PP HH:mm", { locale: dateLocale })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Lead history */}
          <div>
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className="flex w-full items-center justify-between px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
            >
              History
              <span className="normal-case tracking-normal">{showHistory ? 'Hide' : 'Show'}</span>
            </button>
            {showHistory && (
              <div className="mt-3 px-1">
                <LeadHistory contactId={contact.id} refreshKey={historyKey} limit={30} />
              </div>
            )}
          </div>

          {canManageContactTags && (
            <>
              <div className="my-4 border-t border-border" />
              <BlockContactButton contact={contact} />
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

const inInbox = (f: FieldDef) => f.show_in_inbox;

/** The lead's custom details shown beside the chat (fields marked "Show in the inbox"). */
function InboxDetails({ contactId }: { contactId: string }) {
  const fields = useFieldDefs("contact");
  if (!fields || !fields.some(inInbox)) return null;
  return (
    <>
      <div className="my-4 border-t border-border" />
      <div className="space-y-2">
        <p className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Details</p>
        <RecordFieldsPanel key={contactId} entity="contact" recordId={contactId} include={inInbox} />
      </div>
    </>
  );
}
