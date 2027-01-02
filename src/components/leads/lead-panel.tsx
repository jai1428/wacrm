'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { CalendarClock, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { getDateLocale } from '@/i18n/date-locale';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { followUpBucket, followUpPresets, leadSourceLabel, toLocalInput } from '@/lib/leads/leads';
import type { Contact, LeadDisposition } from '@/types';
import { LeadOwnerSelect } from './lead-owner';

export const DISPOSITION_DOT: Record<string, string> = {
  blue: 'bg-sky-500',
  green: 'bg-green-500',
  emerald: 'bg-emerald-600',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  purple: 'bg-violet-500',
  gray: 'bg-neutral-400',
};

export type LeadFields = Pick<
  Contact,
  'id' | 'disposition_id' | 'next_follow_up_at' | 'follow_up_note' | 'first_touched_at' | 'last_touched_at' | 'lead_source' | 'created_at'
> &
  Partial<Pick<Contact, 'assigned_to'>>;

let cache: { accountId: string; list: LeadDisposition[] } | null = null;

/** The workspace's dispositions, in order. Cached for the session. */
export function useDispositions(): LeadDisposition[] | null {
  const { accountId } = useAuth();
  const [list, setList] = useState<LeadDisposition[] | null>(
    cache && cache.accountId === accountId ? cache.list : null,
  );
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from('lead_dispositions')
      .select('id, account_id, label, color, position, is_closed')
      .eq('account_id', accountId)
      .order('position')
      .then(({ data }) => {
        const rows = (data ?? []) as LeadDisposition[];
        cache = { accountId, list: rows };
        if (!cancelled) setList(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);
  return list;
}

export function clearDispositionCache() {
  cache = null;
}

const BUCKET_STYLE = {
  overdue: 'bg-red-500/10 text-red-600 dark:text-red-400',
  today: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  upcoming: 'bg-muted text-muted-foreground',
} as const;

const PRESET_KEYS = ['inHours', 'tomorrow', 'inDays', 'nextMonday'] as const;
const KNOWN_SOURCES = ['whatsapp', 'whatsapp_ad', 'link', 'manual', 'import', 'api', 'broadcast_csv', 'integration', 'website_chat'];
/** Social sources, labelled in the Intent messages (roadmap #60). */
const SOCIAL_SOURCES = ['instagram', 'messenger', 'instagram_comment', 'facebook_comment'];
/** Lead form sources, labelled in the LeadAds messages (roadmap #72). */
const LEAD_FORM_SOURCES = ['facebook_lead_form', 'instagram_lead_form'];

/** Lead source names in the person's language. */
export function useLeadSourceLabel(): (source: string | null | undefined) => string {
  const t = useTranslations('Leads');
  const ti = useTranslations('Intent');
  const tl = useTranslations('LeadAds');
  return (source) =>
    !source
      ? t('sources.unknown')
      : KNOWN_SOURCES.includes(source)
        ? t(`sources.${source}`)
        : SOCIAL_SOURCES.includes(source)
          ? ti(`sources.${source}`)
          : LEAD_FORM_SOURCES.includes(source)
            ? tl(`sources.${source}`)
            : leadSourceLabel(source);
}

/**
 * Disposition, next follow-up, touched status and source for one lead.
 * Saves straight away and hands the saved fields back to the parent.
 */
export function LeadPanel({
  contact,
  onChange,
  compact = false,
}: {
  contact: LeadFields;
  onChange?: (patch: Partial<LeadFields>) => void;
  compact?: boolean;
}) {
  const dispositions = useDispositions();
  const t = useTranslations('LeadPanel');
  const tl = useTranslations('Leads');
  const format = useFormatter();
  const dateLocale = getDateLocale(useLocale());
  const sourceLabel = useLeadSourceLabel();
  const [saving, setSaving] = useState(false);
  const [editingFollowUp, setEditingFollowUp] = useState(false);
  const [when, setWhen] = useState(toLocalInput(contact.next_follow_up_at));
  const [note, setNote] = useState(contact.follow_up_note ?? '');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form when another lead is shown
    setWhen(toLocalInput(contact.next_follow_up_at));
    setNote(contact.follow_up_note ?? '');
    setEditingFollowUp(false);
  }, [contact.id, contact.next_follow_up_at, contact.follow_up_note]);

  async function save(patch: Partial<LeadFields>, success?: string) {
    setSaving(true);
    const { data, error } = await createClient()
      .from('contacts')
      .update(patch)
      .eq('id', contact.id)
      .select('disposition_id, next_follow_up_at, follow_up_note, first_touched_at, last_touched_at')
      .single();
    setSaving(false);
    if (error || !data) {
      toast.error(t('saveFailed'));
      return false;
    }
    onChange?.(data as Partial<LeadFields>);
    if (success) toast.success(success);
    return true;
  }

  async function saveFollowUp(at: Date | null) {
    const ok = await save(
      { next_follow_up_at: at ? at.toISOString() : null, follow_up_note: at ? note.trim() || null : null },
      at ? t('followUpSet', { date: format.dateTime(at, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('followUpCleared'),
    );
    if (ok) setEditingFollowUp(false);
  }

  const current = dispositions?.find((d) => d.id === contact.disposition_id) ?? null;
  const bucket = followUpBucket(contact.next_follow_up_at);
  const touched = !!contact.first_touched_at;

  return (
    <div className={cn('space-y-3', compact ? 'text-xs' : 'text-sm')}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
            touched ? 'bg-muted text-muted-foreground' : 'bg-red-500/10 text-red-600 dark:text-red-400',
          )}
          title={
            touched
              ? t('firstTouched', { date: format.dateTime(new Date(contact.first_touched_at!), { dateStyle: 'medium', timeStyle: 'short' }) })
              : t('neverTouched')
          }
        >
          {touched
            ? t('touched', { ago: formatDistanceToNow(new Date(contact.last_touched_at ?? contact.first_touched_at!), { addSuffix: true, locale: dateLocale }) })
            : t('untouched', { ago: formatDistanceToNow(new Date(contact.created_at), { locale: dateLocale }) })}
        </span>
        <span className="text-[11px] text-muted-foreground">{t('source', { source: sourceLabel(contact.lead_source) })}</span>
      </div>

      <LeadOwnerSelect contactId={contact.id} value={contact.assigned_to} onChange={(owner) => onChange?.({ assigned_to: owner })} />

      <label className="block space-y-1">
        <span className="font-medium text-foreground">{t('disposition')}</span>
        <div className="flex items-center gap-2">
          {current && <span className={cn('size-2.5 shrink-0 rounded-full', DISPOSITION_DOT[current.color] ?? 'bg-neutral-400')} />}
          <select
            value={contact.disposition_id ?? ''}
            disabled={!dispositions || saving}
            onChange={(e) => {
              const next = dispositions?.find((d) => d.id === e.target.value) ?? null;
              const patch: Partial<LeadFields> = { disposition_id: next?.id ?? null };
              // A closed outcome needs no follow-up.
              if (next?.is_closed && contact.next_follow_up_at) patch.next_follow_up_at = null;
              save(patch);
            }}
            className="h-8 w-full rounded-md border border-border bg-background px-2 text-foreground disabled:opacity-60"
          >
            <option value="">{t('notSet')}</option>
            {(dispositions ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        {dispositions && dispositions.length === 0 && (
          <span className="block text-[11px] text-muted-foreground">
            {t.rich('noDispositions', {
              link: (c) => (
                <Link href="/settings?tab=fields" className="text-primary underline">
                  {c}
                </Link>
              ),
            })}
          </span>
        )}
      </label>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-foreground">{t('nextFollowUp')}</span>
          {!editingFollowUp && (
            <button type="button" onClick={() => setEditingFollowUp(true)} className="text-[11px] text-primary hover:underline">
              {contact.next_follow_up_at ? t('change') : t('set')}
            </button>
          )}
        </div>
        {!editingFollowUp &&
          (contact.next_follow_up_at ? (
            <div className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="text-foreground">
                  {format.dateTime(new Date(contact.next_follow_up_at), { dateStyle: 'medium', timeStyle: 'short' })}{' '}
                  {bucket && (
                    <span className={cn('ml-1 rounded px-1.5 py-0.5 text-[10px] font-medium', BUCKET_STYLE[bucket])}>
                      {tl(`bucket.${bucket}`)}
                    </span>
                  )}
                </p>
                {contact.follow_up_note && <p className="text-[11px] text-muted-foreground">{contact.follow_up_note}</p>}
              </div>
              <button
                type="button"
                aria-label={t('clear')}
                onClick={() => saveFollowUp(null)}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">{t('none')}</p>
          ))}
        {editingFollowUp && (
          <div className="space-y-2 rounded-lg border border-border p-2">
            <div className="flex flex-wrap gap-1">
              {followUpPresets().map((p, i) => (
                <button
                  key={PRESET_KEYS[i] ?? p.label}
                  type="button"
                  onClick={() => setWhen(toLocalInput(p.at.toISOString()))}
                  className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground"
                >
                  {PRESET_KEYS[i] ? tl(`presets.${PRESET_KEYS[i]}`) : p.label}
                </button>
              ))}
            </div>
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              aria-label={t('dateTime')}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-foreground"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={t('notePlaceholder')}
              aria-label={t('note')}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-foreground placeholder:text-muted-foreground"
            />
            <div className="flex gap-2">
              <Button size="sm" disabled={!when || saving} onClick={() => saveFollowUp(new Date(when))}>
                {saving && <Loader2 className="size-3.5 animate-spin" />}
                {t('save')}
              </Button>
              <Button size="sm" variant="outline" className="border-border" onClick={() => setEditingFollowUp(false)}>
                {t('cancel')}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">{t('dueHint')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
