import type { SupabaseClient } from '@supabase/supabase-js';

import { phoneCountryLikePattern, findPhoneCountry } from '@/lib/contacts/phone-country';
import { contactSearchFilter, contactSearchPattern } from '@/lib/contacts/search-filter';
import { dayBounds, leadSourceLabel } from '@/lib/leads/leads';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { formatFieldValue, type FieldDef } from '@/lib/custom-fields/field-types';

export type TouchedFilter = '' | 'touched' | 'untouched';

/** How a custom field is compared (see custom_value_matches in migration 084). */
export type FieldOp = 'is' | 'is_not' | 'contains' | 'gte' | 'lte' | 'has' | 'empty' | 'not_empty';
export interface FieldFilter {
  field: string;
  op: FieldOp;
  value?: string;
}
const FIELD_OPS: FieldOp[] = ['is', 'is_not', 'contains', 'gte', 'lte', 'has', 'empty', 'not_empty'];
export const NO_VALUE_OPS: FieldOp[] = ['empty', 'not_empty'];

/** The comparisons that make sense for each field type. */
export function opsForType(type: string): { op: FieldOp; label: string }[] {
  const presence = [
    { op: 'not_empty' as const, label: 'is filled in' },
    { op: 'empty' as const, label: 'is empty' },
  ];
  switch (type) {
    case 'number':
    case 'currency':
      return [{ op: 'gte', label: 'is at least' }, { op: 'lte', label: 'is at most' }, { op: 'is', label: 'equals' }, ...presence];
    case 'date':
    case 'datetime':
      return [{ op: 'gte', label: 'is on or after' }, { op: 'lte', label: 'is on or before' }, ...presence];
    case 'select':
    case 'boolean':
      return [{ op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' }, ...presence];
    case 'multiselect':
      return [{ op: 'has', label: 'includes' }, ...presence];
    default:
      return [{ op: 'contains', label: 'contains' }, { op: 'is', label: 'is exactly' }, ...presence];
  }
}
export type FollowUpFilter = '' | 'overdue' | 'today' | 'upcoming' | 'none';
/** Where a contact can be reached: a WhatsApp number, Instagram or Messenger. */
export type ChannelFilter = '' | 'whatsapp' | 'instagram' | 'messenger';
const CHANNELS: ChannelFilter[] = ['whatsapp', 'instagram', 'messenger'];

/**
 * The filters on the Contacts page. A saved segment stores exactly
 * this, and a "Saved segment" broadcast audience applies it.
 */
export interface ContactFilters {
  search?: string;
  tagIds?: string[];
  countryCode?: string | null;
  dispositionId?: string;
  touched?: TouchedFilter;
  followUp?: FollowUpFilter;
  leadSource?: string;
  companyId?: string;
  /** Conditions on custom lead fields; all must match. */
  fields?: FieldFilter[];
  channel?: ChannelFilter;
  /** Lead owner: a teammate's user id, or 'none' for leads without an owner. */
  owner?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOUCHED: TouchedFilter[] = ['touched', 'untouched'];
const FOLLOW_UP: FollowUpFilter[] = ['overdue', 'today', 'upcoming', 'none'];

/** Reads filters saved as JSON, dropping anything malformed. */
export function normalizeFilters(raw: unknown): ContactFilters {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const id = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : undefined);
  const out: ContactFilters = {};
  const search = str(r.search);
  if (search) out.search = search;
  if (Array.isArray(r.tagIds)) {
    const tags = r.tagIds.filter((t): t is string => typeof t === 'string' && UUID.test(t)).slice(0, 50);
    if (tags.length) out.tagIds = tags;
  }
  const country = str(r.countryCode, 8);
  if (country && findPhoneCountry(country)) out.countryCode = country;
  const disposition = id(r.dispositionId);
  if (disposition) out.dispositionId = disposition;
  if (TOUCHED.includes(r.touched as TouchedFilter)) out.touched = r.touched as TouchedFilter;
  if (FOLLOW_UP.includes(r.followUp as FollowUpFilter)) out.followUp = r.followUp as FollowUpFilter;
  const source = str(r.leadSource, 40);
  if (source && /^[a-z_]+$/.test(source)) out.leadSource = source;
  const company = id(r.companyId);
  if (company) out.companyId = company;
  if (CHANNELS.includes(r.channel as ChannelFilter)) out.channel = r.channel as ChannelFilter;
  if (r.owner === 'none') out.owner = 'none';
  else if (id(r.owner)) out.owner = r.owner as string;
  if (Array.isArray(r.fields)) {
    const fields: FieldFilter[] = [];
    for (const raw of r.fields.slice(0, 10)) {
      const f = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const fieldId = id(f.field);
      const op = FIELD_OPS.includes(f.op as FieldOp) ? (f.op as FieldOp) : null;
      if (!fieldId || !op) continue;
      if (NO_VALUE_OPS.includes(op)) {
        fields.push({ field: fieldId, op });
        continue;
      }
      const value = str(f.value);
      if (value) fields.push({ field: fieldId, op, value });
    }
    if (fields.length) out.fields = fields;
  }
  return out;
}

export function hasFilters(f: ContactFilters): boolean {
  return Object.keys(normalizeFilters(f)).length > 0;
}

/** The query methods the filters use; Supabase's filter builder has them all. */
interface FilterQuery<Q> {
  or(filters: string): Q;
  like(column: string, pattern: string): Q;
  eq(column: string, value: unknown): Q;
  is(column: string, value: null): Q;
  not(column: string, operator: string, value: unknown): Q;
  lt(column: string, value: string): Q;
  gte(column: string, value: string): Q;
}

/**
 * Applies every filter except tags to a contacts query. Tags need a
 * join, so callers handle them (the RPC, or an id intersection).
 * Follow-up rules match the database: overdue = before now, today =
 * later today, upcoming = from tomorrow.
 */
export function applyContactFilters<Q extends FilterQuery<Q>>(query: Q, f: ContactFilters, now = new Date()): Q {
  let q = query;
  const search = contactSearchFilter((f.search ?? '').trim(), { includeEmail: true, includeHandles: true });
  if (search) q = q.or(search);
  const phone = phoneCountryLikePattern(f.countryCode ?? null);
  if (phone) q = q.like('phone_normalized', phone);
  if (f.dispositionId) q = q.eq('disposition_id', f.dispositionId);
  if (f.touched === 'touched') q = q.not('first_touched_at', 'is', null);
  if (f.touched === 'untouched') q = q.is('first_touched_at', null);
  if (f.followUp) {
    const nowIso = now.toISOString();
    const tomorrow = dayBounds(now).end.toISOString();
    if (f.followUp === 'none') q = q.is('next_follow_up_at', null);
    if (f.followUp === 'overdue') q = q.lt('next_follow_up_at', nowIso);
    if (f.followUp === 'today') q = q.gte('next_follow_up_at', nowIso).lt('next_follow_up_at', tomorrow);
    if (f.followUp === 'upcoming') q = q.gte('next_follow_up_at', tomorrow);
  }
  if (f.leadSource) q = q.eq('lead_source', f.leadSource);
  if (f.companyId) q = q.eq('company_id', f.companyId);
  if (f.channel === 'whatsapp') q = q.not('phone', 'is', null).not('phone', 'eq', '');
  if (f.channel === 'instagram') q = q.not('instagram_id', 'is', null);
  if (f.channel === 'messenger') q = q.not('messenger_id', 'is', null);
  if (f.owner === 'none') q = q.is('assigned_to', null);
  else if (f.owner) q = q.eq('assigned_to', f.owner);
  return q;
}

/** Arguments for the filter_contacts_by_tags RPC (used when tags are picked). */
export function filterRpcParams(f: ContactFilters, now = new Date()) {
  const { start, end } = dayBounds(now);
  return {
    p_tag_ids: f.tagIds ?? [],
    p_search: contactSearchPattern((f.search ?? '').trim()),
    p_phone_pattern: phoneCountryLikePattern(f.countryCode ?? null),
    p_disposition_id: f.dispositionId || null,
    p_touched: f.touched || null,
    p_follow_up: f.followUp || null,
    p_day_start: start.toISOString(),
    p_day_end: end.toISOString(),
    p_lead_source: f.leadSource || null,
    p_company_id: f.companyId || null,
    p_field_filters: f.fields?.length ? f.fields : null,
    p_channel: f.channel || null,
    p_owner: f.owner || null,
  };
}

const CHANNEL_LABELS: Record<Exclude<ChannelFilter, ''>, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  messenger: 'Messenger',
};

const FOLLOW_UP_LABELS: Record<Exclude<FollowUpFilter, ''>, string> = {
  overdue: 'Follow-up overdue',
  today: 'Follow-up later today',
  upcoming: 'Follow-up upcoming',
  none: 'No follow-up',
};

/** True when the filters need the database function (tags or custom fields). */
export function needsFilterRpc(f: ContactFilters): boolean {
  return (f.tagIds?.length ?? 0) > 0 || (f.fields?.length ?? 0) > 0;
}

/** "Budget is at least ₹50,00,000" for one field filter. */
export function describeFieldFilter(
  ff: FieldFilter,
  field: Pick<FieldDef, 'field_name' | 'field_type'> | undefined,
): string {
  const name = field?.field_name ?? 'A field';
  const label = opsForType(field?.field_type ?? 'text').find((o) => o.op === ff.op)?.label ?? ff.op;
  if (NO_VALUE_OPS.includes(ff.op)) return `${name} ${label}`;
  const shown = field ? formatFieldValue(field, ff.value) || ff.value : ff.value;
  return `${name} ${label} ${shown}`;
}

/** Short phrases describing the filters, e.g. ["Untouched", "Tag: VIP"]. */
export function describeFilters(
  f: ContactFilters,
  names: {
    tags?: Map<string, string>;
    dispositions?: Map<string, string>;
    companies?: Map<string, string>;
    fields?: Map<string, Pick<FieldDef, 'field_name' | 'field_type'>>;
    members?: Map<string, string>;
  } = {},
): string[] {
  const parts: string[] = [];
  if (f.search) parts.push(`"${f.search}"`);
  if (f.tagIds?.length) {
    const labels = f.tagIds.map((id) => names.tags?.get(id) ?? 'a tag');
    parts.push(`${labels.length > 1 ? 'Tags' : 'Tag'}: ${labels.join(', ')}`);
  }
  if (f.countryCode) parts.push(`Country code +${f.countryCode}`);
  if (f.dispositionId) parts.push(names.dispositions?.get(f.dispositionId) ?? 'A disposition');
  if (f.touched) parts.push(f.touched === 'touched' ? 'Touched' : 'Untouched');
  if (f.followUp) parts.push(FOLLOW_UP_LABELS[f.followUp]);
  if (f.leadSource) parts.push(`Source: ${leadSourceLabel(f.leadSource)}`);
  if (f.companyId) parts.push(`Company: ${names.companies?.get(f.companyId) ?? 'a company'}`);
  if (f.channel) parts.push(`Channel: ${CHANNEL_LABELS[f.channel]}`);
  if (f.owner) parts.push(f.owner === 'none' ? 'No lead owner' : `Lead owner: ${names.members?.get(f.owner) ?? 'a teammate'}`);
  for (const ff of f.fields ?? []) parts.push(describeFieldFilter(ff, names.fields?.get(ff.field)));
  return parts;
}

/** Every contact id matching the filters (for broadcasts). Tags match any of the picked tags. */
export async function fetchFilteredContactIds(db: SupabaseClient, raw: ContactFilters): Promise<Set<string>> {
  const f = normalizeFilters(raw);
  const now = new Date();
  if (f.fields?.length) {
    // Field conditions are checked by the database, page by page.
    const ids = new Set<string>();
    const params = filterRpcParams(f, now);
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.rpc('filter_contacts_by_tags', { ...params, p_limit: 1000, p_offset: offset });
      if (error) throw error;
      const rows = (data ?? []) as { contact: { id: string } }[];
      for (const r of rows) ids.add(r.contact.id);
      if (rows.length < 1000) break;
    }
    return ids;
  }
  const rows = await fetchAllPages<{ id: string }>((from, to) => {
    // Supabase's builder types are too deep to infer through the generic.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const base = db.from('contacts').select('id') as any;
    return applyContactFilters(base, f, now).order('id').range(from, to);
  });
  const ids = new Set(rows.map((r) => r.id));
  if (!f.tagIds?.length || ids.size === 0) return ids;
  const tagged = await fetchAllPages<{ contact_id: string }>((from, to) =>
    db.from('contact_tags').select('contact_id').in('tag_id', f.tagIds!).order('id').range(from, to),
  );
  const withTag = new Set(tagged.map((r) => r.contact_id));
  return new Set([...ids].filter((id) => withTag.has(id)));
}
