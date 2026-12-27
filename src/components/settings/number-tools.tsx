'use client';

// Settings → WhatsApp → number tools (roadmap #39): the number's profile
// (display name, quality, blue tick), WhatsApp username, blocked numbers
// and how to move a number from another provider. Owners and admins.

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AtSign, BadgeCheck, Ban, ExternalLink, Loader2, Phone, Repeat } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Profile {
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  nameStatus: string | null;
  quality: string | null;
  obaStatus: string | null;
  username: string | null;
  usernameStatus: string | null;
}

interface BlockedRow {
  contactId: string;
  name: string | null;
  phone: string | null;
  blockedAt: string | null;
  onWhatsApp: boolean | null;
}

const WA_MANAGER = 'https://business.facebook.com/wa/manage/phone-numbers/';
const NAME_STATUSES = ['APPROVED', 'AVAILABLE_WITHOUT_REVIEW', 'PENDING_REVIEW', 'DECLINED', 'EXPIRED'];
const VALID = /^(?=.*[a-z])(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{3,35}$/;

function Status({ tone, children }: { tone: 'good' | 'wait' | 'bad' | 'none'; children: React.ReactNode }) {
  const cls =
    tone === 'good'
      ? 'bg-status-good/10 text-status-good'
      : tone === 'wait'
        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
        : tone === 'bad'
          ? 'bg-destructive/10 text-destructive'
          : 'bg-muted text-muted-foreground';
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

const nameTone = (s: string | null) => (s === 'APPROVED' || s === 'AVAILABLE_WITHOUT_REVIEW' ? 'good' : s === 'DECLINED' || s === 'EXPIRED' ? 'bad' : s ? 'wait' : 'none');
const obaTone = (s: string | null) => (s === 'APPROVED' ? 'good' : s === 'REJECTED' ? 'bad' : s === 'PENDING' ? 'wait' : 'none');
const qualityTone = (s: string | null) => (s === 'GREEN' ? 'good' : s === 'YELLOW' ? 'wait' : s === 'RED' ? 'bad' : 'none');

export function NumberToolsCard() {
  const t = useTranslations('NumberTools');
  const format = useFormatter();
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [username, setUsernameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [blocked, setBlocked] = useState<BlockedRow[]>([]);
  const [elsewhere, setElsewhere] = useState<{ phone: string | null; userId: string | null }[]>([]);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, b] = await Promise.all([fetch('/api/whatsapp/number-profile').catch(() => null), fetch('/api/whatsapp/block').catch(() => null)]);
    if (p?.status === 403 || b?.status === 403) {
      setHidden(true);
      return;
    }
    const pb = (await p?.json().catch(() => ({}))) as { connected?: boolean; profile?: Profile; suggestions?: string[]; error?: string };
    const bb = (await b?.json().catch(() => ({}))) as {
      rows?: BlockedRow[];
      elsewhere?: { phone: string | null; userId: string | null }[];
      remoteError?: string | null;
    };
    setConnected(pb.connected !== false);
    setProfile(pb.profile ?? null);
    setProfileError(pb.error ?? (p?.ok ? null : t('error')));
    setSuggestions(pb.suggestions ?? []);
    setBlocked(bb.rows ?? []);
    setElsewhere(bb.elsewhere ?? []);
    setBlockError(bb.remoteError ?? null);
    setLoading(false);
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on mount
    void load();
  }, [load]);

  async function claim(name: string) {
    const clean = name.trim().replace(/^@/, '').toLowerCase();
    if (!VALID.test(clean)) {
      toast.error(t('usernameInvalid'));
      return;
    }
    setSavingName(true);
    const res = await fetch('/api/whatsapp/number-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: clean }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { status?: string; message?: string; error?: string };
    setSavingName(false);
    if (!res?.ok) {
      toast.error(body.error === 'invalid_username' ? t('usernameInvalid') : (body.message ?? t('error')));
      return;
    }
    toast.success(body.status === 'reserved' ? t('usernameReservedToast', { username: clean }) : t('usernameSavedToast', { username: clean }));
    setUsernameInput('');
    void load();
  }

  async function removeName() {
    if (!window.confirm(t('usernameRemoveConfirm'))) return;
    setSavingName(true);
    const res = await fetch('/api/whatsapp/number-profile', { method: 'DELETE' }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { message?: string };
    setSavingName(false);
    if (!res?.ok) {
      toast.error(body.message ?? t('error'));
      return;
    }
    toast.success(t('usernameRemovedToast'));
    void load();
  }

  async function unblock(row: BlockedRow) {
    setBusy(row.contactId);
    const res = await fetch('/api/whatsapp/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId: row.contactId, action: 'unblock' }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { message?: string };
    setBusy(null);
    if (!res?.ok) {
      toast.error(body.message ?? t('error'));
      return;
    }
    toast.success(t('unblockedToast', { name: row.name || row.phone || '' }));
    void load();
  }

  if (hidden) return null;

  return (
    <Card id="number-tools" className="mt-5 scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Phone className="h-4 w-4" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('loading')}
          </div>
        ) : !connected ? (
          <p className="text-sm text-muted-foreground">{t('notConnected')}</p>
        ) : (
          <>
            {/* Profile */}
            <section className="space-y-3">
              {profileError ? (
                <p className="text-sm text-destructive">{profileError}</p>
              ) : profile ? (
                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                  <div className="rounded-lg border border-border p-3">
                    <dt className="text-xs text-muted-foreground">{t('displayName')}</dt>
                    <dd className="mt-1 font-medium">{profile.verifiedName ?? '—'}</dd>
                    <dd className="mt-1.5">
                      <Status tone={nameTone(profile.nameStatus)}>{t(`nameStatus.${NAME_STATUSES.includes(profile.nameStatus ?? '') ? profile.nameStatus : 'OTHER'}`)}</Status>
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <dt className="text-xs text-muted-foreground">{t('quality')}</dt>
                    <dd className="mt-1 font-medium">{profile.displayPhoneNumber ?? '—'}</dd>
                    <dd className="mt-1.5">
                      <Status tone={qualityTone(profile.quality)}>{t(`qualityStatus.${['GREEN', 'YELLOW', 'RED'].includes(profile.quality ?? '') ? profile.quality : 'UNKNOWN'}`)}</Status>
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                      <BadgeCheck className="h-3.5 w-3.5 text-[#1d9bf0]" aria-hidden />
                      {t('blueTick')}
                    </dt>
                    <dd className="mt-1 font-medium">
                      <Status tone={obaTone(profile.obaStatus)}>
                        {t(`obaStatus.${['APPROVED', 'PENDING', 'REJECTED'].includes(profile.obaStatus ?? '') ? profile.obaStatus : 'NOT_STARTED'}`)}
                      </Status>
                    </dd>
                  </div>
                </dl>
              ) : null}
              {profile && profile.obaStatus !== 'APPROVED' && (
                <div className="rounded-lg bg-muted/50 p-3 text-sm">
                  <p className="font-medium">{t('obaHowTitle')}</p>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted-foreground">
                    <li>{t('obaReq1')}</li>
                    <li>{t('obaReq2')}</li>
                    <li>{t('obaReq3')}</li>
                    <li>{t('obaReq4')}</li>
                  </ul>
                  <p className="mt-1.5 text-muted-foreground">{t('obaNote')}</p>
                  <a href={WA_MANAGER} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    {t('obaApply')}
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>
                </div>
              )}
            </section>

            {/* Username */}
            <section className="space-y-2 border-t border-border pt-5">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <AtSign className="h-4 w-4" aria-hidden />
                {t('usernameTitle')}
              </h3>
              <p className="text-sm text-muted-foreground">{t('usernameDesc')}</p>
              {profile?.username ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">@{profile.username}</span>
                  <Status tone={profile.usernameStatus === 'approved' ? 'good' : 'wait'}>
                    {profile.usernameStatus === 'approved' ? t('usernameLive') : t('usernameReserved')}
                  </Status>
                  <Button variant="ghost" size="sm" onClick={removeName} disabled={savingName}>
                    {t('usernameRemove')}
                  </Button>
                </div>
              ) : suggestions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t('usernameSuggested')}</span>
                  {suggestions.map((s) => (
                    <Button key={s} variant="outline" size="sm" onClick={() => claim(s)} disabled={savingName}>
                      @{s}
                    </Button>
                  ))}
                </div>
              ) : null}
              <form
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  void claim(username);
                }}
              >
                <div className="flex-1 space-y-1">
                  <Label htmlFor="wa-username">{profile?.username ? t('usernameChange') : t('usernameOwn')}</Label>
                  <Input
                    id="wa-username"
                    value={username}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="yourbusiness"
                    maxLength={36}
                    autoComplete="off"
                  />
                </div>
                <Button type="submit" disabled={savingName || !username.trim()}>
                  {savingName && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />}
                  {t('usernameSave')}
                </Button>
              </form>
              <p className="text-xs text-muted-foreground">{t('usernameRules')}</p>
            </section>

            {/* Blocked */}
            <section className="space-y-2 border-t border-border pt-5">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <Ban className="h-4 w-4" aria-hidden />
                {t('blockedTitle')}
              </h3>
              <p className="text-sm text-muted-foreground">{t('blockedDesc')}</p>
              {blockError && <p className="text-sm text-destructive">{blockError}</p>}
              {blocked.length === 0 && elsewhere.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('blockedEmpty')}</p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {blocked.map((row) => (
                    <li key={row.contactId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{row.name || row.phone}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.phone}
                          {row.blockedAt && ` · ${format.dateTime(new Date(row.blockedAt), { dateStyle: 'medium' })}`}
                        </p>
                      </div>
                      <Status tone={row.onWhatsApp ? 'good' : 'wait'}>{row.onWhatsApp ? t('blockedOnWa') : t('blockedMetawoxOnly')}</Status>
                      <Button variant="ghost" size="sm" disabled={busy === row.contactId} onClick={() => unblock(row)}>
                        {t('unblock')}
                      </Button>
                    </li>
                  ))}
                  {elsewhere.map((r) => (
                    <li key={r.phone ?? r.userId ?? ''} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <p className="min-w-0 flex-1 truncate">{r.phone ? `+${r.phone}` : r.userId}</p>
                      <span className="text-xs text-muted-foreground">{t('blockedElsewhere')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Moving a number */}
            <section className="space-y-2 border-t border-border pt-5">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <Repeat className="h-4 w-4" aria-hidden />
                {t('moveTitle')}
              </h3>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                <li>{t('move1')}</li>
                <li>{t('move2')}</li>
                <li>{t('move3')}</li>
                <li>{t('move4')}</li>
              </ol>
              <p className="text-xs text-muted-foreground">{t('moveNote')}</p>
            </section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
