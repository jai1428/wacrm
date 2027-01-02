'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/hooks/use-auth';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { hasMinRole } from '@/lib/auth/roles';
import { createClient } from '@/lib/supabase/client';
import type { AccountMember } from '@/types';

let cache: { accountId: string; list: AccountMember[] } | null = null;

/** Teammates who can own leads (everyone but viewers). Cached for the session. */
export function useLeadOwners(): AccountMember[] | null {
  const { accountId } = useAuth();
  const [list, setList] = useState<AccountMember[] | null>(cache && cache.accountId === accountId ? cache.list : null);
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    fetchAccountMembers()
      .then((m) => {
        const owners = m.filter((x) => x.role !== 'viewer');
        cache = { accountId, list: owners };
        if (!cancelled) setList(owners);
      })
      .catch(() => {
        if (!cancelled) setList([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);
  return list;
}

/**
 * The lead owner of one contact (migration 125). Owners and admins give
 * a lead to any teammate; agents can take a lead with no owner or hand
 * back their own.
 */
export function LeadOwnerSelect({
  contactId,
  value,
  onChange,
}: {
  contactId: string;
  value: string | null | undefined;
  onChange?: (owner: string | null) => void;
}) {
  const t = useTranslations('LeadOwner');
  const { user, accountRole } = useAuth();
  const owners = useLeadOwners();
  const [saving, setSaving] = useState(false);
  const admin = accountRole ? hasMinRole(accountRole, 'admin') : false;
  const me = user?.id ?? null;
  const current = value ?? null;
  // Agents: take a lead with no owner, or give back their own.
  const canEdit = admin || (accountRole === 'agent' && (current === null || current === me));
  const choices = (owners ?? []).filter((m) => admin || m.user_id === me || m.user_id === current);

  async function save(next: string | null) {
    setSaving(true);
    const { error } = await createClient().from('contacts').update({ assigned_to: next }).eq('id', contactId);
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    onChange?.(next);
    toast.success(t('saved'));
  }

  const currentMissing = current && owners && !owners.some((m) => m.user_id === current);
  return (
    <label className="block space-y-1">
      <span className="font-medium text-foreground">{t('label')}</span>
      <select
        value={current ?? ''}
        disabled={!owners || saving || !canEdit}
        onChange={(e) => save(e.target.value || null)}
        className="h-8 w-full rounded-md border border-border bg-background px-2 text-foreground disabled:opacity-60"
        aria-label={t('label')}
      >
        <option value="">{t('none')}</option>
        {currentMissing ? <option value={current}>{t('formerTeammate')}</option> : null}
        {choices.map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {memberLabel(m)}
            {m.user_id === me ? ` (${t('you')})` : ''}
          </option>
        ))}
      </select>
      {!admin && canEdit ? <span className="block text-[11px] text-muted-foreground">{t('agentHint')}</span> : null}
    </label>
  );
}
