'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { hasMinRole } from '@/lib/auth/roles';
import { derivePresence } from '@/lib/presence';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from './settings-panel-head';
import type { AccountMember } from '@/types';

interface Team {
  id: string;
  name: string;
}

interface Routing {
  enabled: boolean;
  team_id: string | null;
  online_only: boolean;
  /** New leads (forms, webhooks, new chats) get a lead owner too (migration 125). */
  assign_leads: boolean;
}

const DEFAULT_ROUTING: Routing = { enabled: false, team_id: null, online_only: true, assign_leads: false };

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="mt-0.5 max-w-[62ch] text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * Teams and automatic assignment of new chats (round-robin). Admins
 * edit; everyone else can see how chats are being routed.
 */
export function RoutingPanel() {
  const { accountId, accountRole } = useAuth();
  const canEdit = accountRole ? hasMinRole(accountRole, 'admin') : false;

  const t = useTranslations('RoutingPanel');
  const tl = useTranslations('LeadOwner');
  const format = useFormatter();
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamMembers, setTeamMembers] = useState<Record<string, Set<string>>>({});
  const [routing, setRouting] = useState<Routing>(DEFAULT_ROUTING);
  const [saved, setSaved] = useState<Routing>(DEFAULT_ROUTING);
  const [presence, setPresence] = useState<Record<string, { status: 'online' | 'away'; last_seen_at: string }>>({});
  const [lastChat, setLastChat] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [newTeam, setNewTeam] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    const db = createClient();
    const [m, t, tm, rs, st, pr] = await Promise.all([
      fetchAccountMembers(),
      db.from('teams').select('id, name').eq('account_id', accountId).order('name'),
      db.from('team_members').select('team_id, user_id').eq('account_id', accountId),
      db.from('routing_settings').select('enabled, team_id, online_only, assign_leads').eq('account_id', accountId).maybeSingle(),
      db.from('routing_state').select('user_id, last_assigned_at').eq('account_id', accountId),
      db.from('member_presence').select('user_id, status, last_seen_at').eq('account_id', accountId),
    ]);
    setMembers(m);
    setTeams((t.data ?? []) as Team[]);
    const byTeam: Record<string, Set<string>> = {};
    for (const row of tm.data ?? []) (byTeam[row.team_id] ??= new Set()).add(row.user_id);
    setTeamMembers(byTeam);
    const r = (rs.data as Routing | null) ?? DEFAULT_ROUTING;
    setRouting(r);
    setSaved(r);
    setLastChat(Object.fromEntries((st.data ?? []).map((x) => [x.user_id, x.last_assigned_at])));
    setPresence(Object.fromEntries((pr.data ?? []).map((x) => [x.user_id, { status: x.status, last_seen_at: x.last_seen_at }])));
    setLoading(false);
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once the workspace is known
    load();
  }, [load]);

  const agents = useMemo(() => members.filter((m) => m.role !== 'viewer'), [members]);
  const now = Date.now();
  const routedAgents = useMemo(
    () => (routing.team_id ? agents.filter((a) => teamMembers[routing.team_id!]?.has(a.user_id)) : agents),
    [agents, routing.team_id, teamMembers],
  );
  const onlineRouted = routedAgents.filter(
    (a) => derivePresence(presence[a.user_id]?.status, presence[a.user_id]?.last_seen_at, now) === 'online',
  );
  const dirty =
    routing.enabled !== saved.enabled ||
    routing.team_id !== saved.team_id ||
    routing.online_only !== saved.online_only ||
    routing.assign_leads !== saved.assign_leads;

  async function saveRouting() {
    if (!accountId) return;
    setSaving(true);
    const { error } = await createClient()
      .from('routing_settings')
      .upsert({ account_id: accountId, ...routing, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed', { error: error.message }));
      return;
    }
    setSaved(routing);
    toast.success(routing.enabled ? t('on') : t('off'));
  }

  async function addTeam() {
    const name = newTeam.trim();
    if (!name || !accountId) return;
    const { data, error } = await createClient().from('teams').insert({ account_id: accountId, name }).select('id, name').single();
    if (error || !data) {
      toast.error(error?.code === '23505' ? t('teamExists') : t('createFailed'));
      return;
    }
    setTeams((t) => [...t, data as Team].sort((a, b) => a.name.localeCompare(b.name)));
    setNewTeam('');
  }

  async function deleteTeam(id: string) {
    const { error } = await createClient().from('teams').delete().eq('id', id);
    setConfirmDelete(null);
    if (error) {
      toast.error(t('deleteFailed'));
      return;
    }
    setTeams((t) => t.filter((x) => x.id !== id));
    if (routing.team_id === id) setRouting((r) => ({ ...r, team_id: null }));
    if (saved.team_id === id) setSaved((r) => ({ ...r, team_id: null }));
  }

  async function toggleMember(teamId: string, userId: string, on: boolean) {
    if (!accountId) return;
    const db = createClient();
    const { error } = on
      ? await db.from('team_members').insert({ team_id: teamId, user_id: userId, account_id: accountId })
      : await db.from('team_members').delete().eq('team_id', teamId).eq('user_id', userId);
    if (error) {
      toast.error(t('updateFailed'));
      return;
    }
    setTeamMembers((prev) => {
      const next = { ...prev, [teamId]: new Set(prev[teamId] ?? []) };
      if (on) next[teamId].add(userId);
      else next[teamId].delete(userId);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />
      {!canEdit && (
        <p className="mb-4 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          {t('adminsOnly')}
        </p>
      )}

      <div className="space-y-5">
        <Section
          title={t('auto')}
          description={t('autoDesc')}
        >
          <label className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium text-foreground">{t('assign')}</span>
            <Switch
              checked={routing.enabled}
              disabled={!canEdit}
              onCheckedChange={(v: boolean) => setRouting((r) => ({ ...r, enabled: v }))}
              aria-label={t('assign')}
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">{t('sendTo')}</span>
              <select
                value={routing.team_id ?? ''}
                disabled={!canEdit}
                onChange={(e) => setRouting((r) => ({ ...r, team_id: e.target.value || null }))}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">{t('allAgents')}</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {t('team', { name: tm.name })}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-3 pt-6">
              <input
                type="checkbox"
                checked={routing.online_only}
                disabled={!canEdit}
                onChange={(e) => setRouting((r) => ({ ...r, online_only: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
              />
              <span className="text-sm text-foreground">
                {t('onlineOnly')}
                <span className="block text-xs text-muted-foreground">{t('onlineOnlyHint')}</span>
              </span>
            </label>
          </div>

          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={routing.assign_leads}
              disabled={!canEdit}
              onChange={(e) => setRouting((r) => ({ ...r, assign_leads: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
            />
            <span className="text-sm text-foreground">
              {tl('routingToggle')}
              <span className="block text-xs text-muted-foreground">
                {routing.assign_leads && !routing.enabled ? tl('routingNeedsOn') : tl('routingHint')}
              </span>
            </span>
          </label>

          <p className="text-xs text-muted-foreground">
            {routedAgents.length === 0
              ? t('nobody')
              : `${t('rotation', { count: routedAgents.length })}${routing.online_only ? t('onlineNow', { count: onlineRouted.length }) : ''}${t('viewersNever')}`}
          </p>

          {canEdit && (
            <Button onClick={saveRouting} disabled={!dirty || saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          )}

          {routedAgents.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {routedAgents.map((a) => {
                const p = derivePresence(presence[a.user_id]?.status, presence[a.user_id]?.last_seen_at, now);
                return (
                  <li key={a.user_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className={`size-2 shrink-0 rounded-full ${
                          p === 'online' ? 'bg-status-good' : p === 'away' ? 'bg-status-warning' : 'bg-muted-foreground/50'
                        }`}
                      />
                      <span className="truncate text-foreground">{memberLabel(a)}</span>
                      <span className="text-xs text-muted-foreground">{t(`presence.${p}`)}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {lastChat[a.user_id]
                        ? t('lastRouted', { date: format.dateTime(new Date(lastChat[a.user_id]), { dateStyle: 'medium', timeStyle: 'short' }) })
                        : t('nextInLine')}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          title={t('teams')}
          description={t('teamsDesc')}
        >
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addTeam();
              }}
              className="flex gap-2"
            >
              <Input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} placeholder={t('teamPlaceholder')} maxLength={60} className="max-w-xs" />
              <Button type="submit" variant="outline" disabled={!newTeam.trim()}>
                <Plus className="h-4 w-4" />
                {t('addTeam')}
              </Button>
            </form>
          )}

          {teams.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noTeams')}</p>
          ) : (
            <div className="space-y-3">
              {teams.map((team) => (
                <div key={team.id} className="rounded-lg border border-border p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {team.name}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        {t('members', { count: teamMembers[team.id]?.size ?? 0 })}
                      </span>
                    </p>
                    {canEdit &&
                      (confirmDelete === team.id ? (
                        <span className="flex items-center gap-2">
                          <Button size="sm" variant="outline" onClick={() => setConfirmDelete(null)} className="border-border">
                            {t('keep')}
                          </Button>
                          <Button size="sm" onClick={() => deleteTeam(team.id)} className="bg-red-600 text-white hover:bg-red-700">
                            {t('deleteTeam')}
                          </Button>
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={t('deleteAria', { name: team.name })}
                          onClick={() => setConfirmDelete(team.id)}
                          className="border-border text-muted-foreground"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {agents.map((a) => (
                      <label key={a.user_id} className="flex items-center gap-2 text-sm text-foreground">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={teamMembers[team.id]?.has(a.user_id) ?? false}
                          onChange={(e) => toggleMember(team.id, a.user_id, e.target.checked)}
                          className="h-4 w-4 accent-[var(--primary)]"
                        />
                        {memberLabel(a)}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
