'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DISPOSITION_DOT, clearDispositionCache } from '@/components/leads/lead-panel';
import type { LeadDisposition } from '@/types';

const COLORS = Object.keys(DISPOSITION_DOT);

/** Edit the workspace's lead dispositions: add, rename, recolour, reorder, delete. */
export function DispositionsManager({ canEdit }: { canEdit: boolean }) {
  const { accountId } = useAuth();
  const [list, setList] = useState<LeadDisposition[] | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function load() {
    if (!accountId) return;
    const { data } = await createClient()
      .from('lead_dispositions')
      .select('id, account_id, label, color, position, is_closed')
      .eq('account_id', accountId)
      .order('position');
    setList((data ?? []) as LeadDisposition[]);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once the workspace is known
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  async function run(work: () => PromiseLike<{ error: unknown }>, failMsg: string) {
    setBusy(true);
    const { error } = await work();
    setBusy(false);
    clearDispositionCache();
    if (error) {
      toast.error(failMsg);
      return false;
    }
    await load();
    return true;
  }

  async function add() {
    const name = label.trim();
    if (!name || !accountId) return;
    const position = (list?.reduce((m, d) => Math.max(m, d.position), 0) ?? 0) + 1;
    const ok = await run(
      () => createClient().from('lead_dispositions').insert({ account_id: accountId, label: name, color: 'blue', position }),
      'Could not add it. The name may already exist.',
    );
    if (ok) setLabel('');
  }

  async function update(id: string, patch: Partial<LeadDisposition>) {
    await run(() => createClient().from('lead_dispositions').update(patch).eq('id', id), "Couldn't save the change.");
  }

  async function move(index: number, dir: -1 | 1) {
    if (!list) return;
    const a = list[index];
    const b = list[index + dir];
    if (!a || !b) return;
    await run(async () => {
      const db = createClient();
      const r1 = await db.from('lead_dispositions').update({ position: b.position }).eq('id', a.id);
      if (r1.error) return r1;
      return db.from('lead_dispositions').update({ position: a.position }).eq('id', b.id);
    }, "Couldn't reorder.");
  }

  async function remove(id: string) {
    setConfirmDelete(null);
    await run(() => createClient().from('lead_dispositions').delete().eq('id', id), "Couldn't delete it.");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground">Lead dispositions</CardTitle>
        <CardDescription className="text-muted-foreground">
          The outcome of each lead, set from the inbox or the contact page and used to filter contacts. Closed outcomes
          (like Converted or Not interested) clear any planned follow-up.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {list === null ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {list.map((d, i) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className={cn('size-2.5 shrink-0 rounded-full', DISPOSITION_DOT[d.color] ?? 'bg-neutral-400')} />
                {canEdit ? (
                  <Input
                    defaultValue={d.label}
                    maxLength={40}
                    aria-label={`Name of ${d.label}`}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== d.label) update(d.id, { label: v });
                    }}
                    className="h-8 w-40"
                  />
                ) : (
                  <span className="text-sm text-foreground">{d.label}</span>
                )}
                {canEdit && (
                  <>
                    <select
                      value={d.color}
                      onChange={(e) => update(d.id, { color: e.target.value })}
                      aria-label={`Colour of ${d.label}`}
                      className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground"
                    >
                      {COLORS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={d.is_closed}
                        onChange={(e) => update(d.id, { is_closed: e.target.checked })}
                        className="size-3.5 accent-[var(--primary)]"
                      />
                      Closed outcome
                    </label>
                    <span className="ml-auto flex items-center gap-1">
                      <Button size="icon-sm" variant="ghost" aria-label={`Move ${d.label} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Move ${d.label} down`}
                        disabled={busy || i === list.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      {confirmDelete === d.id ? (
                        <>
                          <Button size="sm" variant="outline" className="border-border" onClick={() => setConfirmDelete(null)}>
                            Keep
                          </Button>
                          <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(d.id)}>
                            Delete
                          </Button>
                        </>
                      ) : (
                        <Button size="icon-sm" variant="ghost" aria-label={`Delete ${d.label}`} onClick={() => setConfirmDelete(d.id)}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </span>
                  </>
                )}
                {!canEdit && d.is_closed && <span className="text-xs text-muted-foreground">closed</span>}
              </li>
            ))}
            {list.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">No dispositions yet.</li>}
          </ul>
        )}
        {confirmDelete && (
          <p className="text-xs text-muted-foreground">Leads with this disposition will show as Not set.</p>
        )}
        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
            className="flex gap-2"
          >
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="New disposition, e.g. Site visit done" className="max-w-xs" />
            <Button type="submit" variant="outline" disabled={!label.trim() || busy}>
              <Plus className="size-4" />
              Add
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
