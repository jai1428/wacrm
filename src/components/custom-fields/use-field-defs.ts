'use client';

import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { toFieldDef, type FieldDef, type FieldEntity } from '@/lib/custom-fields/field-types';
import type { CustomField } from '@/types';

const cache = new Map<string, FieldDef[]>();
const listeners = new Set<() => void>();

/** Forget loaded fields (after the field list changes) and reload open screens. */
export function invalidateFieldDefs() {
  cache.clear();
  for (const l of listeners) l();
}

const RANK: Record<string, number> = { viewer: 0, agent: 1, admin: 2, owner: 3 };

/** Can someone with this role see the field? */
export function canSeeField(role: string | null | undefined, field: Pick<FieldDef, 'visible_to'>): boolean {
  return (RANK[role ?? 'viewer'] ?? 0) >= (RANK[field.visible_to] ?? 0);
}

/**
 * The workspace's fields for leads, deals or companies, in display order.
 * Fields hidden from the user's role are left out unless `all` is set
 * (the field manager, which only admins use).
 */
export function useFieldDefs(entity: FieldEntity, opts: { all?: boolean } = {}): FieldDef[] | null {
  const { accountId, accountRole } = useAuth();
  const key = `${accountId}:${entity}`;
  const [fields, setFields] = useState<FieldDef[] | null>(() => cache.get(key) ?? null);
  const [version, setVersion] = useState(0);

  const bump = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, [bump]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from('custom_fields')
      .select('*')
      .eq('account_id', accountId)
      .eq('entity', entity)
      .order('position')
      .order('field_name')
      .then(({ data }) => {
        const rows = ((data ?? []) as CustomField[]).map(toFieldDef);
        cache.set(`${accountId}:${entity}`, rows);
        if (!cancelled) setFields(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, entity, version]);

  if (!fields || opts.all) return fields;
  return fields.filter((f) => canSeeField(accountRole, f));
}
