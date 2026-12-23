'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bookmark, Loader2, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/hooks/use-auth';
import { describeFilters, hasFilters, normalizeFilters, type ContactFilters } from '@/lib/contacts/contact-filters';
import { createClient } from '@/lib/supabase/client';
import type { ContactSegment, LeadDisposition, Tag } from '@/types';
import type { FieldDef } from '@/lib/custom-fields/field-types';

/** Segments the current user can see: shared ones and their own. */
export async function loadSegments(accountId: string): Promise<ContactSegment[]> {
  const { data } = await createClient()
    .from('contact_segments')
    .select('id, account_id, name, filters, shared, created_by, created_at')
    .eq('account_id', accountId)
    .order('name');
  return (data ?? []) as ContactSegment[];
}

interface Props {
  filters: ContactFilters;
  onApply: (filters: ContactFilters) => void;
  tags: Pick<Tag, 'id' | 'name'>[];
  dispositions: Pick<LeadDisposition, 'id' | 'label'>[];
  companies: { id: string; name: string }[];
  fields?: Pick<FieldDef, 'id' | 'field_name' | 'field_type'>[];
}

/** Save the Contacts filters as a named segment, or apply a saved one. */
export function SegmentsMenu({ filters, onApply, tags, dispositions, companies, fields = [] }: Props) {
  const { user, accountId, canEditSettings } = useAuth();
  const [open, setOpen] = useState(false);
  const [segments, setSegments] = useState<ContactSegment[] | null>(null);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(true);
  const [saving, setSaving] = useState(false);

  const names = useMemo(
    () => ({
      tags: new Map(tags.map((t) => [t.id, t.name])),
      dispositions: new Map(dispositions.map((d) => [d.id, d.label])),
      companies: new Map(companies.map((c) => [c.id, c.name])),
      fields: new Map(fields.map((f) => [f.id, f])),
    }),
    [tags, dispositions, companies, fields],
  );

  useEffect(() => {
    if (!open || !accountId) return;
    let cancelled = false;
    loadSegments(accountId).then((rows) => {
      if (!cancelled) setSegments(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [open, accountId]);

  const canSave = hasFilters(filters);
  const summary = describeFilters(filters, names);

  async function save() {
    const label = name.trim();
    if (!label || !accountId || !user) return;
    setSaving(true);
    const { data, error } = await createClient()
      .from('contact_segments')
      .insert({ account_id: accountId, name: label, filters: normalizeFilters(filters), shared, created_by: user.id })
      .select('id, account_id, name, filters, shared, created_by, created_at')
      .single();
    setSaving(false);
    if (error || !data) {
      toast.error("Couldn't save the segment.");
      return;
    }
    setSegments((prev) => [...(prev ?? []), data as ContactSegment].sort((a, b) => a.name.localeCompare(b.name)));
    setName('');
    toast.success(`Saved segment "${label}"`);
  }

  async function remove(seg: ContactSegment) {
    const { error } = await createClient().from('contact_segments').delete().eq('id', seg.id);
    if (error) {
      toast.error("Couldn't delete the segment.");
      return;
    }
    setSegments((prev) => (prev ?? []).filter((s) => s.id !== seg.id));
    toast.success(`Deleted segment "${seg.name}"`);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" className="shrink-0 border-border text-muted-foreground hover:bg-muted" />}
      >
        <Bookmark className="size-4" />
        Segments
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-border px-3 py-2">
          <p className="text-sm font-medium text-popover-foreground">Saved segments</p>
          <p className="text-xs text-muted-foreground">Pick one to apply its filters. You can also send a broadcast to a segment.</p>
        </div>
        <div className="max-h-64 overflow-y-auto py-1">
          {segments === null ? (
            <div className="flex justify-center py-4">
              <Loader2 className="size-4 animate-spin text-primary" />
            </div>
          ) : segments.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">No segments yet.</p>
          ) : (
            segments.map((seg) => {
              const segFilters = normalizeFilters(seg.filters);
              const mine = seg.created_by === user?.id;
              return (
                <div key={seg.id} className="group flex items-start gap-1 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      onApply(segFilters);
                      setOpen(false);
                    }}
                    className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  >
                    <span className="flex items-center gap-1.5 text-sm text-popover-foreground">
                      {seg.name}
                      {!seg.shared && <span className="text-[10px] text-muted-foreground">only you</span>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {describeFilters(segFilters, names).join(' · ') || 'All contacts'}
                    </span>
                  </button>
                  {(mine || canEditSettings) && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete segment ${seg.name}`}
                      onClick={() => remove(seg)}
                      className="mt-1 opacity-60 hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>
        <div className="space-y-2 border-t border-border px-3 py-3">
          {canSave ? (
            <>
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-popover-foreground">Current filters:</span> {summary.join(' · ')}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
                className="space-y-2"
              >
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="Segment name, e.g. Hot leads in Delhi"
                  aria-label="Segment name"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={shared}
                      onChange={(e) => setShared(e.target.checked)}
                      className="size-3.5 accent-[var(--primary)]"
                    />
                    <Users className="size-3.5" />
                    Share with my team
                  </label>
                  <Button type="submit" size="sm" disabled={!name.trim() || saving}>
                    {saving && <Loader2 className="size-3.5 animate-spin" />}
                    Save segment
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Set some filters, then save them here as a segment.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
