'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DISPOSITION_DOT, useDispositions } from '@/components/leads/lead-panel';
import { followUpBucket, LEAD_SOURCES } from '@/lib/leads/leads';
import { useLeadSourceLabel } from '@/components/leads/lead-panel';
import { useLeadOwners } from '@/components/leads/lead-owner';
import { useAuth } from '@/hooks/use-auth';
import { memberLabel } from '@/lib/account/members';
import { applyContactFilters, filterRpcParams, needsFilterRpc, normalizeFilters, type ChannelFilter, type ContactFilters, type FieldFilter } from '@/lib/contacts/contact-filters';
import { InstagramGlyph, MessengerGlyph } from '@/components/inbox/channel-badge';
import { FieldFilterMenu } from '@/components/contacts/field-filter-menu';
import { SegmentsMenu } from '@/components/contacts/segments-menu';
import { useCompanies } from '@/components/companies/use-companies';
import { useFieldDefs } from '@/components/custom-fields/use-field-defs';
import { formatFieldValue } from '@/lib/custom-fields/field-types';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import type { Contact, Tag, ContactTag } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Search,
  Plus,
  Upload,
  MoreHorizontal,
  Pencil,
  Trash2,
  Loader2,
  Users,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Filter,
  X,
} from 'lucide-react';
import { ContactForm } from '@/components/contacts/contact-form';
import { ContactDetailView } from '@/components/contacts/contact-detail-view';
import { ImportModal } from '@/components/contacts/import-modal';
import { CustomFieldsManager } from '@/components/contacts/custom-fields-manager';
import { PhoneCountrySelect } from '@/components/contacts/phone-country-select';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { useLocale, useTranslations } from 'next-intl';
import { pageAfterRangeError, pageAfterShrink } from '@/lib/contacts/page-bounds';

const PAGE_SIZE = 25;

interface ContactWithTags extends Contact {
  tags?: Tag[];
}

export default function ContactsPage() {
  const t = useTranslations('Contacts.page');
  const tm = useTranslations('More.contacts');
  const leadSourceLabel = useLeadSourceLabel();
  const locale = useLocale();
  const tGate = useTranslations('GatedButton');
  const supabase = createClient();
  const canEdit = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');

  const [contacts, setContacts] = useState<ContactWithTags[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  // Tag filter — contacts shown must have ANY of these tags (OR).
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [countryCode, setCountryCode] = useState<string | null>(null);
  // Lead filters (migration 080).
  const [dispositionFilter, setDispositionFilter] = useState<string>('');
  const [touchedFilter, setTouchedFilter] = useState<'' | 'touched' | 'untouched'>('');
  const [followUpFilter, setFollowUpFilter] = useState<'' | 'overdue' | 'today' | 'upcoming' | 'none'>('');
  const [leadSourceFilter, setLeadSourceFilter] = useState<string>('');
  const [companyFilter, setCompanyFilter] = useState<string>('');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('');
  // Lead owner: a teammate's id or 'none' (migration 125).
  const [ownerFilter, setOwnerFilter] = useState<string>('');
  const leadOwners = useLeadOwners();
  const { user: me } = useAuth();
  const tOwner = useTranslations('LeadOwner');
  const [fieldFilters, setFieldFilters] = useState<FieldFilter[]>([]);
  const dispositions = useDispositions();
  const companies = useCompanies();
  // Lead fields shown as columns, and their values for the rows on screen.
  const leadFields = useFieldDefs('contact');
  const listFields = useMemo(() => (leadFields ?? []).filter((f) => f.show_in_list).slice(0, 4), [leadFields]);
  const [listValues, setListValues] = useState<Record<string, Record<string, string>>>({});
  // Seeded by /contacts?company=<id> (the Companies page links here) and
  // by ?touched=, ?followUp= and ?source= (the Reports page links here).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const seeded = normalizeFilters({
      companyId: params.get('company') ?? undefined,
      touched: params.get('touched') ?? undefined,
      followUp: params.get('followUp') ?? undefined,
      leadSource: params.get('source') ?? undefined,
      owner: params.get('owner') ?? undefined,
    });
    /* eslint-disable react-hooks/set-state-in-effect -- reads the URL once on load */
    if (seeded.companyId) setCompanyFilter(seeded.companyId);
    if (seeded.touched) setTouchedFilter(seeded.touched);
    if (seeded.followUp) setFollowUpFilter(seeded.followUp);
    if (seeded.leadSource) setLeadSourceFilter(seeded.leadSource);
    if (seeded.owner) setOwnerFilter(seeded.owner);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [editContactTags, setEditContactTags] = useState<ContactTag[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailContactId, setDetailContactId] = useState<string | null>(null);
  // /contacts?contact=<id> opens that lead (a "new lead for you" notification links here).
  useEffect(() => {
    const open = new URLSearchParams(window.location.search).get('contact');
    if (!open || !/^[0-9a-f-]{36}$/i.test(open)) return;
    /* eslint-disable react-hooks/set-state-in-effect -- reads the URL once on load */
    setDetailContactId(open);
    setDetailOpen(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const [importOpen, setImportOpen] = useState(false);
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk selection (page-scoped — only the loaded rows are selectable)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // All tags for display
  const [tagsMap, setTagsMap] = useState<Record<string, Tag>>({});

  // Guards against out-of-order fetch responses: each fetchContacts run
  // claims a sequence number and only the latest is allowed to commit its
  // results. Without this, rapidly toggling tag filters could let a slower
  // earlier request resolve last and render stale rows.
  const fetchSeq = useRef(0);

  const fetchTags = useCallback(async () => {
    const { data } = await supabase.from('tags').select('*');
    if (data) {
      const map: Record<string, Tag> = {};
      data.forEach((t) => (map[t.id] = t));
      setTagsMap(map);
      // Drop any filter selections whose tag no longer exists (e.g. a tag
      // deleted elsewhere) so it can't linger invisibly in the query.
      setSelectedTagIds((prev) => {
        const pruned = prev.filter((id) => map[id]);
        return pruned.length === prev.length ? prev : pruned;
      });
    }
  }, [supabase]);

  const currentFilters = useMemo<ContactFilters>(
    () =>
      normalizeFilters({
        search,
        tagIds: selectedTagIds,
        countryCode,
        dispositionId: dispositionFilter,
        touched: touchedFilter,
        followUp: followUpFilter,
        leadSource: leadSourceFilter,
        companyId: companyFilter,
        fields: fieldFilters,
        channel: channelFilter,
        owner: ownerFilter,
      }),
    [search, selectedTagIds, countryCode, dispositionFilter, touchedFilter, followUpFilter, leadSourceFilter, companyFilter, fieldFilters, channelFilter, ownerFilter],
  );

  /** Replaces every filter at once (applying a saved segment). */
  const applyFilters = useCallback((f: ContactFilters) => {
    setSearch(f.search ?? '');
    setSelectedTagIds(f.tagIds ?? []);
    setCountryCode(f.countryCode ?? null);
    setDispositionFilter(f.dispositionId ?? '');
    setTouchedFilter(f.touched ?? '');
    setFollowUpFilter(f.followUp ?? '');
    setLeadSourceFilter(f.leadSource ?? '');
    setCompanyFilter(f.companyId ?? '');
    setFieldFilters(f.fields ?? []);
    setChannelFilter(f.channel ?? '');
    setOwnerFilter(f.owner ?? '');
    setPage(0);
  }, []);

  const fetchContacts = useCallback(async () => {
    const seq = ++fetchSeq.current;
    setLoading(true);
    // The visible rows are about to change — drop any selection that
    // referred to the old page/search results so the bulk bar can't
    // act on rows the user can no longer see.
    setSelected(new Set());

    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let contactRows: Contact[];
    let count: number;
    let countIsExact = true;

    if (needsFilterRpc(currentFilters)) {
      // Tag filter active — resolve it server-side (join + distinct +
      // windowed total count + pagination) so a tag covering many
      // contacts can't silently truncate the result or overflow an IN
      // clause. See migration 025_filter_contacts_by_tags.
      const { data, error } = await supabase.rpc('filter_contacts_by_tags', {
        ...filterRpcParams(currentFilters),
        p_limit: PAGE_SIZE,
        p_offset: from,
      });
      if (seq !== fetchSeq.current) return; // superseded by a newer fetch
      if (error) {
        toast.error(t('toastFailedLoad'));
        setLoading(false);
        return;
      }
      const rows = (data ?? []) as { contact: Contact; total_count: number }[];
      contactRows = rows.map((r) => r.contact);
      count = rows.length > 0 ? Number(rows[0].total_count) : 0;
      countIsExact = rows.length > 0;
    } else {
      let query = supabase
        .from('contacts')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to);

      query = applyContactFilters(query, currentFilters);

      const { data, count: exactCount, error } = await query;
      if (seq !== fetchSeq.current) return; // superseded by a newer fetch
      const pageInRange = error
        ? pageAfterRangeError(page, PAGE_SIZE, error)
        : null;
      if (pageInRange !== null && pageInRange !== page) {
        setPage(pageInRange);
        return;
      }
      if (error) {
        toast.error(t('toastFailedLoad'));
        setLoading(false);
        return;
      }
      contactRows = data ?? [];
      count = exactCount ?? 0;
    }

    setTotalCount(count);

    const boundedPage = pageAfterShrink(page, count, PAGE_SIZE, countIsExact);
    if (contactRows.length === 0 && boundedPage !== page) {
      setPage(boundedPage);
      return;
    }

    if (contactRows.length === 0) {
      setContacts([]);
      setLoading(false);
      return;
    }

    // Fetch tags for these contacts
    const contactIds = contactRows.map((c) => c.id);
    const { data: contactTags } = await supabase
      .from('contact_tags')
      .select('contact_id, tag_id')
      .in('contact_id', contactIds);
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch

    const tagsByContact: Record<string, string[]> = {};
    contactTags?.forEach((ct) => {
      if (!tagsByContact[ct.contact_id]) tagsByContact[ct.contact_id] = [];
      tagsByContact[ct.contact_id].push(ct.tag_id);
    });

    const enriched: ContactWithTags[] = contactRows.map((c) => ({
      ...c,
      tags: (tagsByContact[c.id] ?? [])
        .map((tid) => tagsMap[tid])
        .filter(Boolean),
    }));

    setContacts(enriched);
    setLoading(false);
  }, [supabase, page, currentFilters, tagsMap, t]);

  useEffect(() => {
    const ids = contacts.map((c) => c.id);
    if (listFields.length === 0 || ids.length === 0) return;
    let cancelled = false;
    supabase
      .from('contact_custom_values')
      .select('contact_id, custom_field_id, value')
      .in('contact_id', ids)
      .in('custom_field_id', listFields.map((f) => f.id))
      .then(({ data }) => {
        if (cancelled) return;
        const map: Record<string, Record<string, string>> = {};
        for (const row of (data ?? []) as { contact_id: string; custom_field_id: string; value: string | null }[]) {
          const forContact = map[row.contact_id] ?? {};
          forContact[row.custom_field_id] = row.value ?? '';
          map[row.contact_id] = forContact;
        }
        setListValues(map);
      });
    return () => {
      cancelled = true;
    };
  }, [contacts, listFields, supabase]);

  // Load-once-on-mount-ish data fetches. Each setter inside runs
  // inside an async promise completion (Supabase await), not
  // synchronously in the effect body, so the cascade the lint rule
  // warns about doesn't apply here.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchTags();
  }, [fetchTags]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContacts();
  }, [fetchContacts]);

  function openAddForm() {
    setEditContact(null);
    setEditContactTags([]);
    setFormOpen(true);
  }

  async function openEditForm(contact: Contact) {
    const { data } = await supabase
      .from('contact_tags')
      .select('*')
      .eq('contact_id', contact.id);
    setEditContact(contact);
    setEditContactTags(data ?? []);
    setFormOpen(true);
  }

  function openDetail(contactId: string) {
    setDetailContactId(contactId);
    setDetailOpen(true);
  }

  function confirmDelete(contact: Contact) {
    setDeleteTarget(contact);
    setDeleteConfirmOpen(true);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('id', deleteTarget.id);

    if (error) {
      toast.error(t('toastFailedDelete'));
    } else {
      toast.success(t('toastDeleted'));
      fetchContacts();
    }

    setDeleting(false);
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
  }

  const allOnPageSelected =
    contacts.length > 0 && contacts.every((c) => selected.has(c.id));
  const someOnPageSelected = contacts.some((c) => selected.has(c.id));

  function toggleSelectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        contacts.forEach((c) => next.delete(c.id));
      } else {
        contacts.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBulkDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setDeleting(true);

    const { error } = await supabase.from('contacts').delete().in('id', ids);

    if (error) {
      toast.error(t('toastBulkFailedDelete'));
    } else {
      toast.success(t('toastBulkDeleted', { count: ids.length }));
      setSelected(new Set());
      fetchContacts();
    }

    setDeleting(false);
    setBulkDeleteOpen(false);
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const hasNext = page < totalPages - 1;
  const hasPrev = page > 0;

  // Tag filter helpers. Every change resets to page 0 — the result set
  // shrinks/grows so page N may no longer be valid (mirrors the search box).
  const allTags = Object.values(tagsMap).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const hasActiveFilters =
    search.trim().length > 0 ||
    selectedTagIds.length > 0 ||
    countryCode !== null ||
    !!dispositionFilter ||
    !!touchedFilter ||
    !!followUpFilter ||
    !!leadSourceFilter ||
    !!companyFilter ||
    !!ownerFilter ||
    fieldFilters.length > 0;

  function toggleTagFilter(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId]
    );
    setPage(0);
  }

  function clearTagFilters() {
    setSelectedTagIds([]);
    setPage(0);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {totalCount > 0 ? t('subtitle', { count: totalCount }) : t('subtitleZero')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEditSettings && (
            <Button
              variant="outline"
              onClick={() => setCustomFieldsOpen(true)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              <SlidersHorizontal className="size-4" />
              {t('customFieldsBtn')}
            </Button>
          )}
          <GatedButton
            variant="outline"
            canAct={canEdit}
            gateReason={tGate('reasons.addOrImportContacts')}
            onClick={() => setImportOpen(true)}
            className="border-border text-muted-foreground hover:bg-muted"
          >
            <Upload className="size-4" />
            {t('importBtn')}
          </GatedButton>
          <GatedButton
            canAct={canEdit}
            gateReason={tGate('reasons.addOrImportContacts')}
            onClick={openAddForm}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="size-4" />
            {t('addContactBtn')}
          </GatedButton>
        </div>
      </div>

      {/* Search + tag filter */}
      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-64 sm:shrink-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                // Reset pagination when the query changes — the result
                // set shrinks/grows, page N may no longer be valid.
                setPage(0);
              }}
              placeholder={t('searchPlaceholder')}
              className="pl-8 bg-card border-border text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  className="border-border text-muted-foreground hover:bg-muted shrink-0"
                />
              }
            >
              <Filter className="size-4" />
              {t('filterByTags')}
              {selectedTagIds.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                  {selectedTagIds.length}
                </span>
              )}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-0">
              <div className="flex items-center justify-between px-3 py-2 border-b border-border">
                <span className="text-sm font-medium text-popover-foreground">
                  {t('filterByTags')}
                </span>
                {selectedTagIds.length > 0 && (
                  <button
                    onClick={clearTagFilters}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    {t('clearAll')}
                  </button>
                )}
              </div>
              {allTags.length === 0 ? (
                <p className="px-3 py-4 text-sm text-muted-foreground text-center">
                  {t('noTagsYet')}
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto py-1">
                  {allTags.map((tag) => (
                    <label
                      key={tag.id}
                      className="flex items-center gap-2.5 px-3 py-1.5 cursor-pointer hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={selectedTagIds.includes(tag.id)}
                        onCheckedChange={() => toggleTagFilter(tag.id)}
                        aria-label={t('filterByTag', { name: tag.name })}
                      />
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span className="text-sm text-popover-foreground truncate">
                        {tag.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>

          <PhoneCountrySelect
            value={countryCode}
            onChange={(next) => {
              setCountryCode(next);
              setPage(0);
            }}
            className="shrink-0 hover:bg-muted"
          />

          <select
            value={channelFilter}
            onChange={(e) => { setChannelFilter(e.target.value as ChannelFilter); setPage(0); }}
            aria-label={tm('byChannel')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground"
          >
            <option value="">{tm('allChannels')}</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="instagram">Instagram</option>
            <option value="messenger">Messenger</option>
          </select>
          <select
            value={dispositionFilter}
            onChange={(e) => { setDispositionFilter(e.target.value); setPage(0); }}
            aria-label={tm('byDisposition')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground"
          >
            <option value="">{tm('allDispositions')}</option>
            {(dispositions ?? []).map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
          <select
            value={ownerFilter}
            onChange={(e) => { setOwnerFilter(e.target.value); setPage(0); }}
            aria-label={tOwner('filterLabel')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground max-w-48"
          >
            <option value="">{tOwner('allOwners')}</option>
            {me ? <option value={me.id}>{tOwner('mine')}</option> : null}
            <option value="none">{tOwner('none')}</option>
            {(leadOwners ?? []).filter((m) => m.user_id !== me?.id).map((m) => (
              <option key={m.user_id} value={m.user_id}>{memberLabel(m)}</option>
            ))}
          </select>
          <select
            value={touchedFilter}
            onChange={(e) => { setTouchedFilter(e.target.value as typeof touchedFilter); setPage(0); }}
            aria-label={tm('byTouched')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground"
          >
            <option value="">{tm('anyTouched')}</option>
            <option value="untouched">{tm('untouched')}</option>
            <option value="touched">{tm('touched')}</option>
          </select>
          <select
            value={followUpFilter}
            onChange={(e) => { setFollowUpFilter(e.target.value as typeof followUpFilter); setPage(0); }}
            aria-label={tm('byFollowUp')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground"
          >
            <option value="">{tm('anyFollowUp')}</option>
            <option value="overdue">{tm('overdue')}</option>
            <option value="today">{tm('today')}</option>
            <option value="upcoming">{tm('upcoming')}</option>
            <option value="none">{tm('noFollowUp')}</option>
          </select>
          <select
            value={leadSourceFilter}
            onChange={(e) => { setLeadSourceFilter(e.target.value); setPage(0); }}
            aria-label={tm('bySource')}
            className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground"
          >
            <option value="">{tm('allSources')}</option>
            {LEAD_SOURCES.map((src) => (
              <option key={src} value={src}>{leadSourceLabel(src)}</option>
            ))}
          </select>
          {(companies?.length ?? 0) > 0 || companyFilter ? (
            <select
              value={companyFilter}
              onChange={(e) => { setCompanyFilter(e.target.value); setPage(0); }}
              aria-label={tm('byCompany')}
              className="h-9 shrink-0 rounded-md border border-border bg-card px-2 text-sm text-muted-foreground max-w-48"
            >
              <option value="">{tm('allCompanies')}</option>
              {(companies ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          ) : null}
          <FieldFilterMenu
            fields={leadFields ?? []}
            value={fieldFilters}
            onChange={(next) => {
              setFieldFilters(next);
              setPage(0);
            }}
          />
          <SegmentsMenu
            filters={currentFilters}
            onApply={applyFilters}
            tags={allTags}
            dispositions={dispositions ?? []}
            companies={companies ?? []}
            fields={leadFields ?? []}
          />
        </div>

        {/* Active tag-filter chips */}
        {selectedTagIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedTagIds.map((id) => {
              const tag = tagsMap[id];
              if (!tag) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: tag.color + '20',
                    color: tag.color,
                  }}
                >
                  {tag.name}
                  <button
                    onClick={() => toggleTagFilter(id)}
                    aria-label={t('removeTagFilter', { name: tag.name })}
                    className="hover:opacity-70"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
            <button
              onClick={clearTagFilters}
              className="text-xs text-muted-foreground hover:text-foreground px-1"
            >
              {t('clearAll')}
            </button>
          </div>
        )}
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-4 py-2">
          <p className="text-sm text-foreground">
            {t('selectedCount', { count: selected.size })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelected(new Set())}
              className="text-muted-foreground hover:text-foreground"
            >
              {t('clearSelection')}
            </Button>
            <GatedButton
              variant="destructive"
              size="sm"
              canAct={canEdit}
              gateReason={tGate('reasons.deleteContacts')}
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 className="size-4" />
              {t('deleteSelected')}
            </GatedButton>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="rounded-lg border border-border overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="w-10">
                <Checkbox
                  checked={allOnPageSelected}
                  indeterminate={!allOnPageSelected && someOnPageSelected}
                  onCheckedChange={toggleSelectAll}
                  disabled={contacts.length === 0}
                  aria-label={t('selectAllOnPage')}
                />
              </TableHead>
              <TableHead className="text-muted-foreground">{t('tableColumns.name')}</TableHead>
              <TableHead className="text-muted-foreground">{t('tableColumns.phone')}</TableHead>
              <TableHead className="text-muted-foreground hidden md:table-cell">{t('tableColumns.email')}</TableHead>
              <TableHead className="text-muted-foreground hidden lg:table-cell">{t('tableColumns.company')}</TableHead>
              <TableHead className="text-muted-foreground hidden md:table-cell">{t('tableColumns.tags')}</TableHead>
              <TableHead className="text-muted-foreground">Disposition</TableHead>
              <TableHead className="text-muted-foreground hidden md:table-cell">Follow-up</TableHead>
              {listFields.map((f) => (
                <TableHead key={f.id} className="hidden text-muted-foreground xl:table-cell">
                  {f.field_name}
                </TableHead>
              ))}
              <TableHead className="text-muted-foreground hidden lg:table-cell">{t('tableColumns.createdAt')}</TableHead>
              <TableHead className="text-muted-foreground w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow className="border-border">
                <TableCell colSpan={10 + listFields.length} className="text-center py-12">
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="size-6 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground">{t('loading')}</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : contacts.length === 0 ? (
              <TableRow className="border-border">
                <TableCell colSpan={10 + listFields.length} className="text-center py-12">
                  <div className="flex flex-col items-center gap-2">
                    <Users className="size-8 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      {hasActiveFilters
                        ? t('noContactsMatch')
                        : t('noContactsYet')}
                    </p>
                    {!hasActiveFilters && (
                      <GatedButton
                        canAct={canEdit}
                        gateReason={tGate('reasons.addOrImportContacts')}
                        variant="outline"
                        size="sm"
                        onClick={openAddForm}
                        className="mt-2 border-border text-muted-foreground hover:bg-muted"
                      >
                        <Plus className="size-3.5" />
                        {t('addFirstContact')}
                      </GatedButton>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              contacts.map((contact) => (
                <TableRow
                  key={contact.id}
                  className="border-border hover:bg-muted/50 cursor-pointer"
                  onClick={() => openDetail(contact.id)}
                >
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected.has(contact.id)}
                      onCheckedChange={() => toggleSelect(contact.id)}
                      aria-label={t('selectContact', { name: contact.name || contact.phone })}
                    />
                  </TableCell>
                  <TableCell className="text-foreground font-medium">
                    {contact.name || <span className="text-muted-foreground italic">{t('unnamed')}</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {contact.phone?.trim() ? (
                      <span className="font-mono">{contact.phone}</span>
                    ) : contact.instagram_id ? (
                      <span className="inline-flex items-center gap-1.5">
                        <InstagramGlyph className="h-3.5 w-3.5 text-pink-500" />
                        {contact.instagram_username ? `@${contact.instagram_username}` : 'Instagram'}
                      </span>
                    ) : contact.messenger_id ? (
                      <span className="inline-flex items-center gap-1.5">
                        <MessengerGlyph className="h-3.5 w-3.5 text-[#0866ff]" />
                        Messenger
                      </span>
                    ) : (
                      '-'
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell text-sm">
                    {contact.email || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell text-sm">
                    {contact.company || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {contact.tags && contact.tags.length > 0 ? (
                        contact.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.id}
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: tag.color + '20',
                              color: tag.color,
                            }}
                          >
                            {tag.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted-foreground text-xs">-</span>
                      )}
                      {contact.tags && contact.tags.length > 3 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{contact.tags.length - 3}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {(() => {
                      const d = dispositions?.find((x) => x.id === contact.disposition_id);
                      if (d) {
                        return (
                          <span className="inline-flex items-center gap-1.5 text-foreground">
                            <span className={`size-2 rounded-full ${DISPOSITION_DOT[d.color] ?? 'bg-neutral-400'}`} />
                            {d.label}
                          </span>
                        );
                      }
                      return contact.first_touched_at ? (
                        <span className="text-muted-foreground">-</span>
                      ) : (
                        <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-400">
                          {tm('untouched')}
                        </span>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="hidden text-xs md:table-cell">
                    {contact.next_follow_up_at ? (
                      <span
                        className={
                          followUpBucket(contact.next_follow_up_at) === 'overdue'
                            ? 'font-medium text-red-600 dark:text-red-400'
                            : followUpBucket(contact.next_follow_up_at) === 'today'
                              ? 'font-medium text-amber-700 dark:text-amber-400'
                              : 'text-muted-foreground'
                        }
                      >
                        {new Date(contact.next_follow_up_at).toLocaleString(locale, {
                          day: 'numeric',
                          month: 'short',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  {listFields.map((f) => (
                    <TableCell key={f.id} className="hidden max-w-40 truncate text-xs text-foreground xl:table-cell">
                      {formatFieldValue(f, listValues[contact.id]?.[f.id]) || <span className="text-muted-foreground">-</span>}
                    </TableCell>
                  ))}
                  <TableCell className="text-muted-foreground text-xs hidden lg:table-cell">
                    {new Date(contact.created_at).toLocaleDateString(locale, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-foreground"
                            onClick={(e) => e.stopPropagation()}
                          />
                        }
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="bg-popover border-border"
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditForm(contact);
                          }}
                          className="text-popover-foreground focus:bg-muted focus:text-foreground"
                        >
                          <Pencil className="size-4" />
                          {t('editAction')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="bg-border" />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmDelete(contact);
                          }}
                        >
                          <Trash2 className="size-4" />
                          {t('deleteAction')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {t('showingPagination', {
              start: page * PAGE_SIZE + 1,
              end: Math.min((page + 1) * PAGE_SIZE, totalCount),
              total: totalCount
            })}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasPrev}
              onClick={() => setPage((p) => p - 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="text-xs text-muted-foreground px-2">
              {t('pageCount', { page: page + 1, total: totalPages })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasNext}
              onClick={() => setPage((p) => p + 1)}
              className="border-border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Contact Form Dialog */}
      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editContact}
        contactTags={editContactTags}
        onSaved={() => {
          fetchContacts();
          fetchTags();
        }}
        onViewExisting={(id) => {
          setFormOpen(false);
          openDetail(id);
        }}
      />

      {/* Contact Detail Sheet */}
      <ContactDetailView
        open={detailOpen}
        onOpenChange={setDetailOpen}
        contactId={detailContactId}
        onUpdated={fetchContacts}
      />

      {/* Import Modal */}
      <ImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={fetchContacts}
      />

      {/* Custom Fields Manager (admin+) */}
      {canEditSettings && (
        <CustomFieldsManager
          open={customFieldsOpen}
          onOpenChange={setCustomFieldsOpen}
        />
      )}

      {/* Delete Confirmation */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">{t('deleteContactTitle')}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t('deleteContactDesc', { name: deleteTarget?.name || deleteTarget?.phone || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-popover border-border">
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Confirmation */}
      <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <DialogContent className="bg-popover border-border text-popover-foreground sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {t('deleteBulkTitle')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t('deleteBulkDesc', { count: selected.size })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-popover border-border">
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleBulkDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('deleteBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
