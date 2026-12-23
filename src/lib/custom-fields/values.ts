import type { SupabaseClient } from '@supabase/supabase-js';

import type { FieldEntity } from './field-types';

const TABLES: Record<FieldEntity, { table: string; key: string }> = {
  contact: { table: 'contact_custom_values', key: 'contact_id' },
  deal: { table: 'deal_custom_values', key: 'deal_id' },
  company: { table: 'company_custom_values', key: 'company_id' },
};

export function valuesTable(entity: FieldEntity) {
  return TABLES[entity];
}

/** A record's custom values by field id (hidden fields are left out by the database). */
export async function loadCustomValues(db: SupabaseClient, entity: FieldEntity, recordId: string): Promise<Record<string, string>> {
  const { table, key } = TABLES[entity];
  const { data, error } = await db.from(table).select('custom_field_id, value').eq(key, recordId);
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const row of (data ?? []) as { custom_field_id: string; value: string | null }[]) {
    out[row.custom_field_id] = row.value ?? '';
  }
  return out;
}

/** Splits cleaned values into rows to save and fields to clear. */
export function planValueWrites(entity: FieldEntity, recordId: string, values: Record<string, string>) {
  const { key } = TABLES[entity];
  const upserts: Record<string, string>[] = [];
  const cleared: string[] = [];
  for (const [fieldId, raw] of Object.entries(values)) {
    const value = (raw ?? '').trim();
    if (value) upserts.push({ [key]: recordId, custom_field_id: fieldId, value });
    else cleared.push(fieldId);
  }
  return { upserts, cleared };
}

/** Saves cleaned values (run them through checkAll first). */
export async function saveCustomValues(
  db: SupabaseClient,
  entity: FieldEntity,
  recordId: string,
  values: Record<string, string>,
): Promise<void> {
  const { table, key } = TABLES[entity];
  const { upserts, cleared } = planValueWrites(entity, recordId, values);
  if (upserts.length) {
    const { error } = await db.from(table).upsert(upserts, { onConflict: `${key},custom_field_id` });
    if (error) throw error;
  }
  if (cleared.length) {
    const { error } = await db.from(table).delete().eq(key, recordId).in('custom_field_id', cleared);
    if (error) throw error;
  }
}
