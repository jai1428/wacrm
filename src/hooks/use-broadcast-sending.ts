'use client';

import { formatFieldValue, type FieldType } from '@/lib/custom-fields/field-types';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import {
  resolveAudienceContacts,
  type AudienceConfig,
} from '@/lib/broadcast-audience';
import { normalizeKey } from '@/lib/contacts/dedupe';
import { contactVariableValue } from '@/lib/broadcast-variables';
import { fetchAllInChunks } from '@/lib/supabase/paged-query';
import { AB_LABELS, splitAudience, type AbMetric } from '@/lib/broadcasts/ab-test';
import { Contact, MessageTemplate } from '@/types';
import { getT } from '@/lib/i18n/translate';

export type {
  AudienceConfig,
  CustomFieldFilter,
  CustomFieldOperator,
} from '@/lib/broadcast-audience';

/**
 * Variable mapping — each template placeholder (by key, usually "1",
 * "2", …) is resolved at send time. `field` maps to a built-in contact
 * field (name/phone/email/company); `custom_field` maps to a
 * contact_custom_values.value row keyed by the custom_fields.id stored
 * in `value`.
 */
export type VariableMapping =
  | { type: 'static'; value: string }
  | { type: 'field'; value: string }
  | { type: 'custom_field'; value: string }
  /** A column of the uploaded CSV, by header; `value` is the header. */
  | { type: 'csv_column'; value: string };

interface BroadcastPayload {
  name: string;
  template: MessageTemplate;
  audience: AudienceConfig;
  variables: Record<string, VariableMapping>;
  /**
   * Media URL for an IMAGE/VIDEO/DOCUMENT header. Required at send
   * time for media-header templates — Meta rejects the send without
   * it. Passed through as `messageParams.headerMediaUrl`; the builder
   * falls back to the template's stored URL only when this is empty.
   */
  headerMediaUrl?: string;
}

/** 'paused': broadcast safety (roadmap #63) paused it to protect the number. */
export type BroadcastSendInterruption = 'lease_lost' | 'lease_error' | 'paused';

export interface BroadcastSendOutcome {
  broadcastId: string;
  interruption: BroadcastSendInterruption | null;
}

export interface ExperimentVariant {
  template: MessageTemplate;
  variables: Record<string, VariableMapping>;
  headerMediaUrl?: string;
}

export interface ExperimentPayload {
  name: string;
  audience: AudienceConfig;
  /** Version A first. */
  variants: ExperimentVariant[];
  testShare: number;
  waitMinutes: number;
  metric: AbMetric;
  autoSend: boolean;
}

interface UseBroadcastSendingReturn {
  createAndSendExperiment: (
    payload: ExperimentPayload,
    opts?: { scheduledAt?: string | null },
  ) => Promise<{ experimentId: string }>;
  /** Saves the broadcast and hands it to the server; `scheduledAt` (ISO) sends it later. */
  createAndSendBroadcast: (
    payload: BroadcastPayload,
    opts?: { scheduledAt?: string | null },
  ) => Promise<BroadcastSendOutcome>;
  isProcessing: boolean;
  progress: number;
}

/** `broadcast_recipients` inserts are independent of the send rate. */
const INSERT_BATCH_SIZE = 200;

/** contactId → (customFieldId → value). */
type CustomValueIndex = Map<string, Map<string, string>>;

/**
 * Per-contact resolution of custom-field placeholders. Static and
 * built-in-field mappings resolve synchronously; custom fields read
 * from a pre-built index to avoid N+1 queries during the send loop.
 */
export function resolveVariables(
  variables: Record<string, VariableMapping>,
  contact: Contact,
  customValues?: Map<string, string>,
  csvValues?: Record<string, string>,
): string[] {
  // Keys are typically "1","2",... — numeric-aware sort keeps
  // {{1}} before {{10}}.
  const keys = Object.keys(variables).sort((a, b) => {
    const an = Number(a);
    const bn = Number(b);
    if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
    return a.localeCompare(b);
  });

  return keys.map((key) => {
    const v = variables[key];
    if (v.type === 'static') return v.value;

    if (v.type === 'field') return contactVariableValue(contact, v.value) ?? '';

    if (v.type === 'csv_column') return csvValues?.[v.value] ?? '';

    // custom_field
    return customValues?.get(v.value) ?? '';
  });
}

/**
 * Bulk-fetch contact_custom_values for a set of contacts. Returns an
 * index keyed by contact_id → field_id → value.
 */
async function fetchCustomValueIndex(
  supabase: ReturnType<typeof createClient>,
  contactIds: string[],
): Promise<CustomValueIndex> {
  const index: CustomValueIndex = new Map();
  const rows = await fetchAllInChunks<
    {
      contact_id: string;
      custom_field_id: string;
      value: string | null;
      custom_fields: { field_type: string } | { field_type: string }[] | null;
    },
    string
  >(contactIds, (slice, from, to) =>
    supabase
      .from('contact_custom_values')
      .select('contact_id, custom_field_id, value, custom_fields(field_type)')
      .in('contact_id', slice)
      .order('id')
      .range(from, to),
  );

  for (const row of rows) {
    const bucket = index.get(row.contact_id) ?? new Map<string, string>();
    // Sent as people read it: ₹ amounts, dates, Yes/No, joined lists.
    const def = Array.isArray(row.custom_fields) ? row.custom_fields[0] : row.custom_fields;
    const type = (def?.field_type ?? 'text') as FieldType;
    bucket.set(row.custom_field_id, formatFieldValue({ field_type: type }, row.value ?? '') || (row.value ?? ''));
    index.set(row.contact_id, bucket);
  }
  return index;
}

/** The media URL for an image/video/document header, if the template has one. */
function mediaHeaderUrl(payload: BroadcastPayload): string | null {
  const type = payload.template.header_type;
  if (type !== 'image' && type !== 'video' && type !== 'document') return null;
  return payload.headerMediaUrl?.trim() || null;
}

export function useBroadcastSending(): UseBroadcastSendingReturn {
  const t = getT('Broadcasts.sending');
  const tStart = getT('BroadcastSchedule');
  const tAb = getT('AbTest');
  const { accountId } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);

  async function resolveAudience(audience: AudienceConfig): Promise<Contact[]> {
    const supabase = createClient();
    return resolveAudienceContacts(supabase, audience, (rows) =>
      upsertCsvContacts(supabase, rows),
    );
  }

  /**
   * CSV uploads arrive as raw phone/name pairs, not DB rows. Before we
   * can insert broadcast_recipients (whose contact_id FKs contacts.id),
   * we need real contacts.id UUIDs. So: look up each CSV phone in the
   * caller's contacts table; insert any that don't exist; return the
   * resolved set.
   *
   * Pre-existing implementation synthesized `csv-N` strings as
   * contact_id, which failed the UUID cast on insert — every CSV
   * broadcast silently created zero recipients.
   *
   * Matching is on the normalized number throughout, so it agrees with
   * the account-wide unique index rather than colliding with it.
   */
  async function upsertCsvContacts(
    supabase: ReturnType<typeof createClient>,
    csvRows: { phone: string; name?: string }[],
  ): Promise<Contact[]> {
    if (csvRows.length === 0) return [];

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      throw new Error(t('notSignedIn'));
    }
    if (!accountId) {
      throw new Error(t('notLinkedToAccount'));
    }

    // De-duplicate within the CSV on the NORMALIZED number — the same
    // key the DB's UNIQUE (account_id, phone_normalized) index uses
    // (migration 022). Keyed on the raw string instead, "+1 555-0100"
    // and "15550100" survived as two rows and the insert below died on
    // a 23505, failing the whole broadcast.
    const uniqueByKey = new Map<string, { phone: string; name?: string }>();
    for (const row of csvRows) {
      const key = normalizeKey(row.phone);
      if (key && !uniqueByKey.has(key)) uniqueByKey.set(key, row);
    }
    const keys = [...uniqueByKey.keys()];

    // Single round-trip lookup of the contacts already in this ACCOUNT.
    // Scoping to `user_id` missed rows a teammate created on a shared
    // account, so those numbers looked new and their inserts collided
    // with the account-wide unique index.
    let existing: Contact[];
    try {
      existing = await fetchAllInChunks<Contact, string>(
        keys,
        (slice, from, to) =>
          supabase
            .from('contacts')
            .select('*')
            .eq('account_id', accountId)
            .in('phone_normalized', slice)
            .order('id')
            .range(from, to),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(t('lookupCsvContactsFailed', { error: message }));
    }

    const byKey = new Map<string, Contact>();
    for (const c of existing) {
      const key = normalizeKey(c.phone ?? '');
      if (key) byKey.set(key, c);
    }

    // Insert only missing contacts, in one batch per 200 rows (PostgREST
    // has a default payload cap — 200 keeps individual requests small).
    const missing = keys
      .filter((k) => !byKey.has(k))
      .map((k) => uniqueByKey.get(k)!)
      .map((row) => ({
        user_id: user.id,
        account_id: accountId,
        phone: row.phone,
        name: row.name ?? null,
      }));

    const INSERT_CHUNK = 200;
    for (let i = 0; i < missing.length; i += INSERT_CHUNK) {
      const chunk = missing.slice(i, i + INSERT_CHUNK);
      const { data: inserted, error: insertErr } = await supabase
        .from('contacts')
        .insert(chunk)
        .select();
      if (insertErr) {
        throw new Error(t('createCsvContactsFailed', { error: insertErr.message }));
      }
      for (const c of (inserted ?? []) as Contact[]) {
        const key = normalizeKey(c.phone ?? '');
        if (key) byKey.set(key, c);
      }
    }

    // Preserve input order so analytics roughly matches the CSV order.
    return keys
      .map((k) => byKey.get(k))
      .filter((c): c is Contact => Boolean(c));
  }

  async function createAndSendBroadcast(
    payload: BroadcastPayload,
    opts: { scheduledAt?: string | null } = {},
  ): Promise<BroadcastSendOutcome> {
    setIsProcessing(true);
    setProgress(0);

    const supabase = createClient();

    try {
      // ── Step 0: Resolve current user ──────────────────────────────
      // broadcasts.user_id is NOT NULL + guarded by RLS
      // (auth.uid() = user_id). Without this, the INSERT below was
      // silently failing with 23502 / 42501 — the wizard would
      // no-op with no feedback.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        throw new Error(t('notSignedIn'));
      }
      if (!accountId) {
        throw new Error(t('notLinkedToAccount'));
      }

      // ── Step 1: Resolve audience contacts ─────────────────────────
      setProgress(5);
      const contacts = await resolveAudience(payload.audience);

      if (contacts.length === 0) {
        throw new Error(t('noContactsForAudience'));
      }

      // ── Step 2: Create broadcast row ──────────────────────────────
      setProgress(10);
      const { data: broadcast, error: broadcastError } = await supabase
        .from('broadcasts')
        .insert({
          user_id: user.id,
          account_id: accountId,
          name: payload.name,
          template_name: payload.template.name,
          template_language: payload.template.language ?? 'en_US',
          template_variables: payload.variables,
          audience_filter: {
            type: payload.audience.type,
            tagIds: payload.audience.tagIds,
            customField: payload.audience.customField,
            excludeTagIds: payload.audience.excludeTagIds,
            countryCode: payload.audience.countryCode,
            segmentId: payload.audience.segmentId,
            segmentName: payload.audience.segmentName,
            segmentFilters: payload.audience.segmentFilters,
          },
          status: 'draft',
          send_mode: 'server',
          header_media_url: mediaHeaderUrl(payload),
          total_recipients: contacts.length,
          sent_count: 0,
          delivered_count: 0,
          read_count: 0,
          replied_count: 0,
          failed_count: 0,
        })
        .select()
        .single();

      if (broadcastError || !broadcast) {
        throw new Error(
          t('createBroadcastFailed', {
            error: broadcastError?.message ?? t('unknownErrorLower'),
          }),
        );
      }

      // ── Step 3: Insert recipient rows ─────────────────────────────
      // Custom values are fetched BEFORE the insert so each row can
      // carry its resolved template params. Those params are what makes
      // the campaign resumable server-side (issue #472): the send loop
      // below runs in this browser tab, and if the tab goes away the
      // only record of what {{1}} should be for each contact is this
      // column. Resolving once here also means the resume sends exactly
      // what this pass would have.
      setProgress(20);
      const customValueIndex = await fetchCustomValueIndex(
        supabase,
        contacts.map((c) => c.id),
      );
      // CSV broadcasts: each row's own columns, found by phone number.
      const csvValuesByPhone = new Map<string, Record<string, string>>();
      if (payload.audience.type === 'csv') {
        for (const row of payload.audience.csvContacts ?? []) {
          if (row.values) csvValuesByPhone.set(normalizeKey(row.phone), row.values);
        }
      }
      const paramsByContact = new Map(
        contacts.map((contact) => [
          contact.id,
          resolveVariables(
            payload.variables,
            contact,
            customValueIndex.get(contact.id),
            csvValuesByPhone.get(normalizeKey(contact.phone ?? '')),
          ),
        ]),
      );
      const recipientRows = contacts.map((contact) => ({
        broadcast_id: broadcast.id,
        contact_id: contact.id,
        status: 'pending' as const,
        template_params: paramsByContact.get(contact.id) ?? [],
      }));

      for (let i = 0; i < recipientRows.length; i += INSERT_BATCH_SIZE) {
        const batch = recipientRows.slice(i, i + INSERT_BATCH_SIZE);
        const { error: recipientError } = await supabase
          .from('broadcast_recipients')
          .insert(batch);
        if (recipientError) {
          // Previous impl logged and marched on — the broadcast then ran
          // with an incomplete recipient set, so webhook status updates
          // couldn't find some rows and the aggregate counts drifted.
          // Flip the broadcast to failed so the user sees the problem
          // immediately, then throw to abort the send loop.
          await supabase
            .from('broadcasts')
            .update({
              status: 'failed',
              failed_count: contacts.length,
              delivery_lease_until: null,
            })
            .eq('id', broadcast.id);
          throw new Error(
            t('insertRecipientBatchFailed', {
              batch: i / INSERT_BATCH_SIZE + 1,
              error: recipientError.message,
            }),
          );
        }
      }

      // ── Step 4: Hand it to the server (migration 128) ─────────────
      // Recipients are in; only now does the broadcast leave 'draft', so
      // the server never sees a half-inserted list. Scheduled broadcasts
      // wait for their time; the rest start straight away. Either way the
      // servers do the sending and this page can be closed.
      setProgress(80);
      const { error: startError } = await supabase
        .from('broadcasts')
        .update(
          opts.scheduledAt
            ? { status: 'scheduled', scheduled_at: opts.scheduledAt, scheduled_by: user.id }
            : { status: 'sending' },
        )
        .eq('id', broadcast.id);
      if (startError) {
        throw new Error(tStart('startFailed', { error: startError.message }));
      }

      let interruption: BroadcastSendInterruption | null = null;
      if (!opts.scheduledAt) {
        setProgress(90);
        // Start the first pass now rather than waiting up to a minute for
        // the runner. 409 means the runner already took it, which is fine.
        const res = await fetch(`/api/whatsapp/broadcast/${broadcast.id}/resume`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'pending' }),
        }).catch(() => null);
        if (res && res.status === 409) {
          const body = (await res.json().catch(() => ({}))) as { code?: string };
          if (body.code === 'broadcast_paused') interruption = 'paused';
        }
      }

      setProgress(100);
      return { broadcastId: broadcast.id, interruption };
    } finally {
      setIsProcessing(false);
    }
  }

  /**
   * A/B test (roadmap #77): one server broadcast per version for a
   * share of the audience, and the rest held with every version's
   * values worked out, so the winner can be sent from the server.
   */
  async function createAndSendExperiment(
    payload: ExperimentPayload,
    opts: { scheduledAt?: string | null } = {},
  ): Promise<{ experimentId: string }> {
    setIsProcessing(true);
    setProgress(0);
    const supabase = createClient();
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error(t('notSignedIn'));
      if (!accountId) throw new Error(t('notLinkedToAccount'));
      if (payload.variants.length < 2) throw new Error(tAb('needTwo'));

      setProgress(5);
      const contacts = await resolveAudience(payload.audience);
      if (contacts.length < payload.variants.length) throw new Error(t('noContactsForAudience'));

      setProgress(15);
      const customValueIndex = await fetchCustomValueIndex(supabase, contacts.map((c) => c.id));
      const csvValuesByPhone = new Map<string, Record<string, string>>();
      if (payload.audience.type === 'csv') {
        for (const row of payload.audience.csvContacts ?? []) {
          if (row.values) csvValuesByPhone.set(normalizeKey(row.phone), row.values);
        }
      }
      const paramsFor = (variant: ExperimentVariant, contact: Contact) =>
        resolveVariables(
          variant.variables,
          contact,
          customValueIndex.get(contact.id),
          csvValuesByPhone.get(normalizeKey(contact.phone ?? '')),
        );

      const { groups, rest } = splitAudience(contacts, payload.testShare, payload.variants.length);
      const start = opts.scheduledAt ? new Date(opts.scheduledAt) : new Date();
      const decideAt = new Date(start.getTime() + payload.waitMinutes * 60_000);

      setProgress(25);
      const { data: experiment, error: expError } = await supabase
        .from('broadcast_experiments')
        .insert({
          account_id: accountId,
          created_by: user.id,
          name: payload.name,
          test_share: payload.testShare,
          wait_minutes: payload.waitMinutes,
          metric: payload.metric,
          auto_send: payload.autoSend,
          status: 'draft',
          starts_at: start.toISOString(),
          decide_at: decideAt.toISOString(),
        })
        .select('id')
        .single();
      if (expError || !experiment) {
        throw new Error(t('createBroadcastFailed', { error: expError?.message ?? t('unknownErrorLower') }));
      }

      const audienceFilter = {
        type: payload.audience.type,
        tagIds: payload.audience.tagIds,
        customField: payload.audience.customField,
        excludeTagIds: payload.audience.excludeTagIds,
        countryCode: payload.audience.countryCode,
        segmentId: payload.audience.segmentId,
        segmentName: payload.audience.segmentName,
        segmentFilters: payload.audience.segmentFilters,
      };

      // One draft broadcast per version, with its share of people.
      const broadcastIds: string[] = [];
      for (let i = 0; i < payload.variants.length; i++) {
        const variant = payload.variants[i];
        const label = AB_LABELS[i];
        const people = groups[i];
        const { data: b, error: bErr } = await supabase
          .from('broadcasts')
          .insert({
            user_id: user.id,
            account_id: accountId,
            name: `${payload.name} · ${label}`,
            template_name: variant.template.name,
            template_language: variant.template.language ?? 'en_US',
            template_variables: variant.variables,
            audience_filter: audienceFilter,
            status: 'draft',
            send_mode: 'server',
            header_media_url: mediaHeaderUrl({ ...payload, template: variant.template, variables: variant.variables, headerMediaUrl: variant.headerMediaUrl }),
            experiment_id: experiment.id,
            variant_label: label,
            total_recipients: people.length,
            sent_count: 0,
            delivered_count: 0,
            read_count: 0,
            replied_count: 0,
            failed_count: 0,
          })
          .select('id')
          .single();
        if (bErr || !b) throw new Error(t('createBroadcastFailed', { error: bErr?.message ?? t('unknownErrorLower') }));
        broadcastIds.push(b.id);
        const rows = people.map((c) => ({
          broadcast_id: b.id,
          contact_id: c.id,
          status: 'pending' as const,
          template_params: paramsFor(variant, c),
        }));
        for (let j = 0; j < rows.length; j += INSERT_BATCH_SIZE) {
          const { error: rErr } = await supabase.from('broadcast_recipients').insert(rows.slice(j, j + INSERT_BATCH_SIZE));
          if (rErr) throw new Error(t('insertRecipientBatchFailed', { batch: j / INSERT_BATCH_SIZE + 1, error: rErr.message }));
        }
        setProgress(25 + Math.round(((i + 1) / payload.variants.length) * 30));
      }

      // Everyone else waits for the winner, with every version's values ready.
      const holdRows = rest.map((c) => ({
        experiment_id: experiment.id,
        contact_id: c.id,
        params: Object.fromEntries(payload.variants.map((v, i) => [AB_LABELS[i], paramsFor(v, c)])),
      }));
      for (let j = 0; j < holdRows.length; j += INSERT_BATCH_SIZE) {
        const { error: hErr } = await supabase.from('experiment_holdouts').insert(holdRows.slice(j, j + INSERT_BATCH_SIZE));
        if (hErr) throw new Error(t('insertRecipientBatchFailed', { batch: j / INSERT_BATCH_SIZE + 1, error: hErr.message }));
        setProgress(55 + Math.round(((j + INSERT_BATCH_SIZE) / Math.max(holdRows.length, 1)) * 30));
      }

      // Start every version (or schedule them), then the test.
      setProgress(90);
      for (const id of broadcastIds) {
        const { error: sErr } = await supabase
          .from('broadcasts')
          .update(
            opts.scheduledAt
              ? { status: 'scheduled', scheduled_at: opts.scheduledAt, scheduled_by: user.id }
              : { status: 'sending' },
          )
          .eq('id', id);
        if (sErr) throw new Error(tStart('startFailed', { error: sErr.message }));
      }
      await supabase.from('broadcast_experiments').update({ status: 'testing' }).eq('id', experiment.id);
      if (!opts.scheduledAt) {
        await Promise.all(
          broadcastIds.map((id) =>
            fetch(`/api/whatsapp/broadcast/${id}/resume`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ scope: 'pending' }),
            }).catch(() => null),
          ),
        );
      }
      setProgress(100);
      return { experimentId: experiment.id };
    } finally {
      setIsProcessing(false);
    }
  }

  return { createAndSendBroadcast, createAndSendExperiment, isProcessing, progress };
}
