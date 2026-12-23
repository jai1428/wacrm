'use client';

import { useEffect, useState } from 'react';

import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import type { Company } from '@/types';

type CompanyOption = Pick<Company, 'id' | 'name'>;

let cache: { accountId: string; list: CompanyOption[] } | null = null;

/** The workspace's companies (id and name), sorted by name. Cached for the session. */
export function useCompanies(): CompanyOption[] | null {
  const { accountId } = useAuth();
  const [list, setList] = useState<CompanyOption[] | null>(
    cache && cache.accountId === accountId ? cache.list : null,
  );
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from('companies')
      .select('id, name')
      .eq('account_id', accountId)
      .order('name')
      .limit(1000)
      .then(({ data }) => {
        const rows = (data ?? []) as CompanyOption[];
        cache = { accountId, list: rows };
        if (!cancelled) setList(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);
  return list;
}

export function clearCompanyCache() {
  cache = null;
}
