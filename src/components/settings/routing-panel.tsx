'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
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
}

const DEFAULT_ROUTING: Routing = { enabled: false, team_id: null, online_only: true };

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
      db.from('routing_settings').select('enabled, team_id, online_only').eq('account_id', accountId).maybeSingle(),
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
    routing.enabled !== saved.enabled || routing.team_id !== saved.team_id || routing.online_only !== saved.online_only;

  async function saveRouting() {
    if (!accountId) return;
    setSaving(true);
    const { error } = await createClient()
      .from('routing_settings')
      .upsert({ account_id: accountId, ...routing, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) {
      toast.error(`Couldn't save routing: ${error.message}`);
      return;
    }
    setSaved(routing);
    toast.success(routing.enabled ? 'Automatic assignment is on' : 'Automatic assignment is off');
  }

  async function addTeam() {
    const name = newTeam.trim();
    if (!name || !accountId) return;
    const { data, error } = await createClient().from('teams').insert({ account_id: accountId, name }).select('id, name').single();
    if (error || !data) {
      toast.error(error?.code === '23505' ? 'A team with that name already exists.' : "Couldn't create the team.");
      return;
    }
    setTeams((t) => [...t, data as Team].sort((a, b) => a.name.localeCompare(b.name)));
    setNewTeam('');
  }

  async function deleteTeam(id: string) {
    const { error } = await createClient().from('teams').delete().eq('id', id);
    setConfirmDelete(null);
    if (error) {
      toast.error("Couldn't delete the team.");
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
      toast.error("Couldn't update the team.");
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
        title="Teams & routing"
        description="Share new chats fairly across your team. Each new or unassigned chat goes to the agent who got a chat least recently."
      />
      {!canEdit && (
        <p className="mb-4 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          Only owners and admins can change these settings.
        </p>
      )}

      <div className="space-y-5">
        <Section
          title="Automatic assignment"
          description="When a customer messages and the chat has no agent, Metawox assigns one and notifies them. Chats keep their agent, so returning customers reach the same person."
        >
          <label className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium text-foreground">Assign new chats automatically</span>
            <Switch
              checked={routing.enabled}
              disabled={!canEdit}
              onCheckedChange={(v: boolean) => setRouting((r) => ({ ...r, enabled: v }))}
              aria-label="Assign new chats automatically"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-foreground">Send chats to</span>
              <select
                value={routing.team_id ?? ''}
                disabled={!canEdit}
                onChange={(e) => setRouting((r) => ({ ...r, team_id: e.target.value || null }))}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">All agents and admins</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    Team: {t.name}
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
                Only agents who are online
                <span className="block text-xs text-muted-foreground">
                  If nobody is online, the chat stays unassigned and shows under Unassigned.
                </span>
              </span>
            </label>
          </div>

          <p className="text-xs text-muted-foreground">
            {routedAgents.length === 0
              ? 'Nobody can receive chats yet. Add agents to the team, or send chats to all agents.'
              : `${routedAgents.length} ${routedAgents.length === 1 ? 'person' : 'people'} in rotation${
                  routing.online_only ? `, ${onlineRouted.length} online now` : ''
                }. Viewers never receive chats.`}
          </p>

          {canEdit && (
            <Button onClick={saveRouting} disabled={!dirty || saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save routing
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
                      <span className="text-xs text-muted-foreground">{p}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {lastChat[a.user_id]
                        ? `Last routed chat ${new Date(lastChat[a.user_id]).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                        : 'Next in line'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          title="Teams"
          description="Group agents, for example Sales and Support, then send new chats to one team. A person can be in more than one team."
        >
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addTeam();
              }}
              className="flex gap-2"
            >
              <Input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} placeholder="Team name, e.g. Sales" maxLength={60} className="max-w-xs" />
              <Button type="submit" variant="outline" disabled={!newTeam.trim()}>
                <Plus className="h-4 w-4" />
                Add team
              </Button>
            </form>
          )}

          {teams.length === 0 ? (
            <p className="text-sm text-muted-foreground">No teams yet. Without teams, chats go to all agents and admins.</p>
          ) : (
            <div className="space-y-3">
              {teams.map((team) => (
                <div key={team.id} className="rounded-lg border border-border p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {team.name}{' '}
                      <span className="text-xs font-normal text-muted-foreground">
                        {teamMembers[team.id]?.size ?? 0} {(teamMembers[team.id]?.size ?? 0) === 1 ? 'member' : 'members'}
                      </span>
                    </p>
                    {canEdit &&
                      (confirmDelete === team.id ? (
                        <span className="flex items-center gap-2">
                          <Button size="sm" variant="outline" onClick={() => setConfirmDelete(null)} className="border-border">
                            Keep
                          </Button>
                          <Button size="sm" onClick={() => deleteTeam(team.id)} className="bg-red-600 text-white hover:bg-red-700">
                            Delete team
                          </Button>
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Delete team ${team.name}`}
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
