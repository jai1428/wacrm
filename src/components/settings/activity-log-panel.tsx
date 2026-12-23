'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { ACTIVITY_AREAS, activityAreaOptions, activityCsv, describeActivity, type ActivityRow } from '@/lib/activity/describe';
import { SettingsPanelHead } from './settings-panel-head';

const PAGE = 50;
const EXPORT_MAX = 5000;

interface Filters {
  person: string; // user id, 'system', or ''
  area: string; // area label or ''
  from: string; // YYYY-MM-DD
  to: string;
  search: string;
}

const EMPTY: Filters = { person: '', area: '', from: '', to: '', search: '' };

/** Who changed what in the workspace. Owners and admins only (the database enforces it too). */
export function ActivityLogPanel() {
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const areas = useMemo(() => activityAreaOptions(), []);
  const [members, setMembers] = useState<{ user_id: string; name: string }[]>([]);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    createClient()
      .from('profiles')
      .select('user_id, full_name, email')
      .eq('account_id', accountId)
      .then(({ data }) =>
        setMembers(
          ((data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]).map((m) => ({
            user_id: m.user_id,
            name: m.full_name || m.email || 'A teammate',
          })),
        ),
      );
  }, [accountId]);

  const nameOf = useCallback(
    (id: string | null) => (id ? (members.find((m) => m.user_id === id)?.name ?? 'A former teammate') : null),
    [members],
  );

  const query = useCallback(
    (f: Filters) => {
      let q = createClient()
        .from('activity_log')
        .select('id, actor_user_id, action, entity_type, entity_id, entity_label, details, created_at')
        .eq('account_id', accountId ?? '')
        .order('created_at', { ascending: false });
      if (f.person === 'system') q = q.is('actor_user_id', null);
      else if (f.person) q = q.eq('actor_user_id', f.person);
      if (f.area) {
        const types = areas.find((a) => a.label === f.area)?.types ?? [];
        q = q.in('entity_type', types);
      }
      if (f.from) q = q.gte('created_at', new Date(`${f.from}T00:00:00`).toISOString());
      if (f.to) {
        const end = new Date(`${f.to}T00:00:00`);
        end.setDate(end.getDate() + 1);
        q = q.lt('created_at', end.toISOString());
      }
      const term = f.search.trim().replace(/[%_,()]/g, ' ').trim();
      if (term) q = q.ilike('entity_label', `%${term}%`);
      return q;
    },
    [accountId, areas],
  );

  useEffect(() => {
    if (!accountId || !isAdmin) return;
    let cancelled = false;
    query(filters)
      .range(page * PAGE, page * PAGE + PAGE)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          toast.error("Couldn't load the activity log.");
          setRows([]);
          return;
        }
        const list = (data ?? []) as ActivityRow[];
        setHasMore(list.length > PAGE);
        setRows(list.slice(0, PAGE));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, isAdmin, filters, page, query]);

  function update(patch: Partial<Filters>) {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
    setRows(null);
  }

  async function exportCsv() {
    setExporting(true);
    const all: ActivityRow[] = [];
    for (let from = 0; from < EXPORT_MAX; from += 1000) {
      const { data, error } = await query(filters).range(from, Math.min(from + 999, EXPORT_MAX - 1));
      if (error) {
        setExporting(false);
        toast.error("Couldn't export the activity log.");
        return;
      }
      all.push(...((data ?? []) as ActivityRow[]));
      if (!data || data.length < 1000) break;
    }
    const blob = new Blob(['\ufeff' + activityCsv(all, nameOf)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `metawox-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExporting(false);
    toast.success(`Exported ${all.length} ${all.length === 1 ? 'entry' : 'entries'}${all.length >= EXPORT_MAX ? ' (the latest 5,000)' : ''}.`);
  }

  const selectCls = 'h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground';
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY);

  return (
    <section className="max-w-4xl animate-in fade-in-50 space-y-4 duration-200">
      <SettingsPanelHead
        title="Activity log"
        description="Who changed what in your workspace: fields, templates, automations, team, WhatsApp and more. Kept for one year. Secrets like tokens are never recorded."
      />

      {!isAdmin ? (
        <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Only owners and admins can see the activity log.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={filters.search}
                onChange={(e) => update({ search: e.target.value })}
                placeholder="Search by item name"
                aria-label="Search by item name"
                className="border-border bg-card pl-8"
              />
            </div>
            <select value={filters.person} onChange={(e) => update({ person: e.target.value })} aria-label="Person" className={selectCls}>
              <option value="">Everyone</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.name}
                </option>
              ))}
              <option value="system">Metawox (automatic)</option>
            </select>
            <select value={filters.area} onChange={(e) => update({ area: e.target.value })} aria-label="Area" className={selectCls}>
              <option value="">All areas</option>
              {areas.map((a) => (
                <option key={a.label} value={a.label}>
                  {a.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              From
              <input type="date" value={filters.from} onChange={(e) => update({ from: e.target.value })} className={selectCls} />
            </label>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              To
              <input type="date" value={filters.to} onChange={(e) => update({ to: e.target.value })} className={selectCls} />
            </label>
            {filtered && (
              <Button variant="ghost" size="sm" onClick={() => update(EMPTY)}>
                Clear
              </Button>
            )}
            <Button variant="outline" size="sm" className="ml-auto border-border" onClick={exportCsv} disabled={exporting || !rows?.length}>
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Export CSV
            </Button>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {rows === null ? (
              <div className="flex justify-center py-10">
                <Loader2 className="size-5 animate-spin text-primary" />
              </div>
            ) : rows.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {filtered ? 'Nothing matches these filters.' : 'No changes recorded yet. Changes to your setup will appear here.'}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                    <time dateTime={r.created_at} className="w-36 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {new Date(r.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </time>
                    <span className="min-w-0 flex-1 text-sm text-foreground">{describeActivity(r, nameOf(r.actor_user_id))}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ACTIVITY_AREAS[r.entity_type]?.area ?? r.entity_type}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {(page > 0 || hasMore) && (
            <div className="flex items-center justify-between">
              <Button variant="outline" size="sm" className="border-border" disabled={page === 0} onClick={() => { setPage((p) => p - 1); setRows(null); }}>
                Newer
              </Button>
              <span className="text-xs text-muted-foreground">Page {page + 1}</span>
              <Button variant="outline" size="sm" className="border-border" disabled={!hasMore} onClick={() => { setPage((p) => p + 1); setRows(null); }}>
                Older
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
