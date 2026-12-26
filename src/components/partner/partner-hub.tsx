'use client';

// Partner hub (roadmap #37): the clients a partner manages, their own
// wallets, and the actions they can take for each client.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Building2,
  Copy,
  Handshake,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Plus,
  Send,
  Trash2,
  UserPlus,
  WalletCards,
} from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { INDUSTRIES } from '@/lib/custom-fields/industry-packs';
import { formatCredits, formatMessageUnits } from '@/lib/wallets/levels';
import { monthlyMargin } from '@/lib/partners/input';

interface Client {
  id: string;
  name: string;
  origin: 'created' | 'linked';
  monthlyPriceInr: number | null;
  notes: string | null;
  acceptedAt: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerSignedIn: boolean;
  planId: string | null;
  subStatus: string | null;
  members: number | null;
  contacts: number | null;
  messagesSent30d: number | null;
  lastInboundAt: string | null;
  whatsappConnected: boolean | null;
  messageBalance: number | null;
  aiBalance: number | null;
}

interface Plan {
  id: string;
  name: string;
  monthlyPriceInr: number | null;
}

interface HubData {
  partner: { name: string; discountPct: number; maxClients: number };
  wallets: { message: number; ai: number };
  tokensPerCredit: number;
  plans: Plan[];
  clients: Client[];
  requests: { email: string; sentAt: string }[];
}

type Dialogs =
  | { kind: 'add' }
  | { kind: 'link' }
  | { kind: 'recharge'; client: Client }
  | { kind: 'plan'; client: Client }
  | { kind: 'remove'; client: Client }
  | { kind: 'link-ready'; client: string; url: string }
  | null;

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: { error: 'network' } };
  }
}

export function PartnerHub() {
  const t = useTranslations('Partner');
  const format = useFormatter();
  const [data, setData] = useState<HubData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [query, setQuery] = useState('');

  const errorText = useCallback(
    (code: unknown) => {
      const key = typeof code === 'string' ? code : 'generic';
      return t.has(`errors.${key}`) ? t(`errors.${key}`) : t('errors.generic');
    },
    [t]
  );

  const load = useCallback(async () => {
    const r = await call('/api/partner');
    if (!r.ok) {
      setFailed(typeof r.body.error === 'string' ? r.body.error : 'generic');
      return;
    }
    setFailed(null);
    setData(r.body as unknown as HubData);
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const plansById = useMemo(() => new Map((data?.plans ?? []).map((p) => [p.id, p])), [data]);

  const earnings = useMemo(() => {
    if (!data) return null;
    let total = 0;
    let counted = 0;
    for (const c of data.clients) {
      const m = monthlyMargin(c.monthlyPriceInr, c.planId ? plansById.get(c.planId)?.monthlyPriceInr ?? null : null, data.partner.discountPct);
      if (m != null) {
        total += m;
        counted++;
      }
    }
    return counted ? total : null;
  }, [data, plansById]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data?.clients ?? [];
    if (!q) return list;
    return list.filter((c) => [c.name, c.ownerName, c.ownerEmail].some((v) => v?.toLowerCase().includes(q)));
  }, [data, query]);

  if (failed) {
    return (
      <div className="space-y-6">
        <PageHeader icon={Handshake} title={t('title')} description={t('description')} />
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {failed === 'not_partner' ? t('notPartner') : failed === 'partner_paused' ? t('paused') : errorText(failed)}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="size-6 animate-spin text-primary" aria-label={t('loading')} />
      </div>
    );
  }

  const inr = (n: number) => format.number(n, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const used = data.clients.length + data.requests.length;
  const full = data.clients.length >= data.partner.maxClients;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Handshake}
        title={t('title')}
        description={t('descriptionNamed', { partner: data.partner.name })}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialog({ kind: 'link' })} disabled={full}>
              <UserPlus className="size-4" />
              {t('linkExisting')}
            </Button>
            <Button onClick={() => setDialog({ kind: 'add' })} disabled={full}>
              <Plus className="size-4" />
              {t('addClient')}
            </Button>
          </div>
        }
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('stats.clients')} value={t('stats.clientsValue', { count: data.clients.length, max: data.partner.maxClients })} />
        <Stat label={t('stats.messageWallet')} value={formatMessageUnits(data.wallets.message)} hint={t('stats.walletHint')} />
        <Stat label={t('stats.aiWallet')} value={formatCredits(data.wallets.ai, data.tokensPerCredit)} hint={t('stats.walletHint')} />
        <Stat
          label={t('stats.earnings')}
          value={earnings == null ? t('stats.earningsUnknown') : inr(earnings)}
          hint={t('stats.discount', { pct: data.partner.discountPct })}
        />
      </dl>
      {full && <p className="text-sm text-muted-foreground">{t('full', { max: data.partner.maxClients })}</p>}
      {used > 0 && used >= data.partner.maxClients && !full && (
        <p className="text-sm text-muted-foreground">{t('nearlyFull')}</p>
      )}

      <section aria-labelledby="clients-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="clients-heading" className="text-base font-semibold">
            {t('clientsHeading')}
          </h2>
          {data.clients.length > 5 && (
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
              className="w-full sm:w-64"
            />
          )}
        </div>

        {data.clients.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <Building2 className="size-7 text-muted-foreground" aria-hidden />
              <p className="font-medium">{t('empty.title')}</p>
              <p className="max-w-md text-sm text-muted-foreground">{t('empty.body')}</p>
              <Button onClick={() => setDialog({ kind: 'add' })}>
                <Plus className="size-4" />
                {t('addClient')}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <ul className="space-y-3">
            {visible.map((c) => (
              <li key={c.id}>
                <ClientRow
                  client={c}
                  plan={c.planId ? plansById.get(c.planId) : undefined}
                  tokensPerCredit={data.tokensPerCredit}
                  onRecharge={() => setDialog({ kind: 'recharge', client: c })}
                  onPlan={() => setDialog({ kind: 'plan', client: c })}
                  onRemove={() => setDialog({ kind: 'remove', client: c })}
                  onSetupLink={async () => {
                    const r = await call(`/api/partner/clients/${c.id}/setup-link`, { method: 'POST' });
                    if (!r.ok) return toast.error(errorText(r.body.error));
                    setDialog({ kind: 'link-ready', client: c.name, url: String(r.body.setupLink) });
                  }}
                />
              </li>
            ))}
            {visible.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{t('noMatch')}</li>}
          </ul>
        )}
      </section>

      {data.requests.length > 0 && (
        <section aria-labelledby="requests-heading" className="space-y-3">
          <div>
            <h2 id="requests-heading" className="text-base font-semibold">
              {t('requests.heading')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('requests.hint')}</p>
          </div>
          <Card>
            <CardContent className="divide-y divide-border p-0">
              {data.requests.map((r) => (
                <div key={r.email} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{r.email}</p>
                    <p className="text-muted-foreground">
                      {t('requests.sent', { date: format.dateTime(new Date(r.sentAt), { dateStyle: 'medium' }) })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const res = await call(`/api/partner/clients/link?email=${encodeURIComponent(r.email)}`, { method: 'DELETE' });
                      if (!res.ok) return toast.error(errorText(res.body.error));
                      toast.success(t('requests.cancelled'));
                      void load();
                    }}
                  >
                    {t('requests.cancel')}
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}

      {dialog?.kind === 'add' && (
        <AddClientDialog
          plans={data.plans}
          onClose={() => setDialog(null)}
          onCreated={(name, url) => {
            setDialog({ kind: 'link-ready', client: name, url });
            void load();
          }}
          errorText={errorText}
        />
      )}
      {dialog?.kind === 'link' && (
        <LinkDialog
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            toast.success(t('link.sent'));
            void load();
          }}
          errorText={errorText}
        />
      )}
      {dialog?.kind === 'recharge' && (
        <RechargeDialog
          client={dialog.client}
          wallets={data.wallets}
          tokensPerCredit={data.tokensPerCredit}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void load();
          }}
          errorText={errorText}
        />
      )}
      {dialog?.kind === 'plan' && (
        <PlanDialog
          client={dialog.client}
          plans={data.plans}
          discountPct={data.partner.discountPct}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            void load();
          }}
          errorText={errorText}
        />
      )}
      {dialog?.kind === 'link-ready' && (
        <SetupLinkDialog client={dialog.client} url={dialog.url} onClose={() => setDialog(null)} />
      )}
      <AlertDialog open={dialog?.kind === 'remove'} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('remove.title', { name: dialog?.kind === 'remove' ? dialog.client.name : '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('remove.body')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (dialog?.kind !== 'remove') return;
                const r = await call(`/api/partner/clients/${dialog.client.id}`, { method: 'DELETE' });
                if (!r.ok) return toast.error(errorText(r.body.error));
                toast.success(t('remove.done'));
                setDialog(null);
                void load();
              }}
            >
              {t('remove.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

function ClientRow({
  client: c,
  plan,
  tokensPerCredit,
  onRecharge,
  onPlan,
  onRemove,
  onSetupLink,
}: {
  client: Client;
  plan: Plan | undefined;
  tokensPerCredit: number;
  onRecharge: () => void;
  onPlan: () => void;
  onRemove: () => void;
  onSetupLink: () => void;
}) {
  const t = useTranslations('Partner');
  const format = useFormatter();
  const waiting = c.origin === 'created' && !c.ownerSignedIn;
  const lowMessage = (c.messageBalance ?? 0) < 100 * 10000;

  return (
    <Card>
      <CardContent className="grid gap-4 py-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)_auto] md:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-semibold">{c.name}</p>
            {plan && <Badge variant="secondary">{plan.name}</Badge>}
            {waiting && <Badge variant="outline">{t('row.notSignedIn')}</Badge>}
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {[c.ownerName, c.ownerEmail].filter(Boolean).join(', ')}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t('row.whatsapp')}</dt>
            <dd className={c.whatsappConnected ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
              {c.whatsappConnected ? t('row.connected') : t('row.notConnected')}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('row.sent30d')}</dt>
            <dd className="tabular-nums">{format.number(c.messagesSent30d ?? 0)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('row.messageWallet')}</dt>
            <dd className={`tabular-nums ${lowMessage ? 'text-amber-700 dark:text-amber-400' : ''}`}>
              {formatMessageUnits(c.messageBalance ?? 0)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('row.aiWallet')}</dt>
            <dd className="tabular-nums">{formatCredits(c.aiBalance ?? 0, tokensPerCredit)}</dd>
          </div>
          <div className="col-span-2 sm:col-span-4">
            <dt className="sr-only">{t('row.activity')}</dt>
            <dd className="text-xs text-muted-foreground">
              {t('row.summary', { members: c.members ?? 0, contacts: c.contacts ?? 0 })}
              {c.lastInboundAt
                ? ` ${t('row.lastCustomer', { when: format.relativeTime(new Date(c.lastInboundAt)) })}`
                : ` ${t('row.noCustomerYet')}`}
            </dd>
          </div>
        </dl>

        <div className="flex gap-2 md:justify-end">
          <Button variant="outline" size="sm" onClick={onRecharge}>
            <WalletCards className="size-4" />
            {t('row.recharge')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              aria-label={t('row.more', { name: c.name })}
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onPlan}>{t('row.planPrice')}</DropdownMenuItem>
              {waiting && (
                <DropdownMenuItem onClick={onSetupLink}>
                  <KeyRound className="size-4" />
                  {t('row.newSetupLink')}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive">
                <Trash2 className="size-4" />
                {t('row.remove')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </CardContent>
    </Card>
  );
}

function AddClientDialog({
  plans,
  onClose,
  onCreated,
  errorText,
}: {
  plans: Plan[];
  onClose: () => void;
  onCreated: (name: string, url: string) => void;
  errorText: (code: unknown) => string;
}) {
  const t = useTranslations('Partner');
  const ti = useTranslations('Industries');
  const [form, setForm] = useState({ businessName: '', ownerName: '', ownerEmail: '', industry: '', planId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const industryLabel = (key: string) => {
    if (!key) return t('add.noIndustry');
    const i = INDUSTRIES.find((x) => x.key === key);
    return ti.has(`${key}.label`) ? ti(`${key}.label`) : i?.label ?? key;
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await call('/api/partner/clients', { method: 'POST', body: JSON.stringify(form) });
            setBusy(false);
            if (!r.ok) return setError(errorText(r.body.error));
            onCreated(form.businessName.trim(), String(r.body.setupLink));
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('add.title')}</DialogTitle>
            <DialogDescription>{t('add.description')}</DialogDescription>
          </DialogHeader>
          <Field id="pc-business" label={t('add.businessName')} value={form.businessName} onChange={set('businessName')} required maxLength={80} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pc-owner" label={t('add.ownerName')} value={form.ownerName} onChange={set('ownerName')} required maxLength={80} />
            <Field id="pc-email" label={t('add.ownerEmail')} type="email" value={form.ownerEmail} onChange={set('ownerEmail')} required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pc-industry">{t('add.industry')}</Label>
              <Select value={form.industry || 'none'} onValueChange={(v) => set('industry')(!v || v === 'none' ? '' : v)}>
                <SelectTrigger id="pc-industry">
                  <SelectValue>{industryLabel(form.industry)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('add.noIndustry')}</SelectItem>
                  {INDUSTRIES.filter((i) => i.key !== 'other').map((i) => (
                    <SelectItem key={i.key} value={i.key}>
                      {industryLabel(i.key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-plan">{t('add.plan')}</Label>
              <Select value={form.planId || 'default'} onValueChange={(v) => set('planId')(!v || v === 'default' ? '' : v)}>
                <SelectTrigger id="pc-plan">
                  <SelectValue>{plans.find((p) => p.id === form.planId)?.name ?? t('add.trialPlan')}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t('add.trialPlan')}</SelectItem>
                  {plans.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('add.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SetupLinkDialog({ client, url, onClose }: { client: string; url: string; onClose: () => void }) {
  const t = useTranslations('Partner');
  const whatsappText = t('setup.whatsappText', { name: client, url });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('setup.title', { name: client })}</DialogTitle>
          <DialogDescription>{t('setup.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="pc-setup-link">{t('setup.label')}</Label>
          <div className="flex gap-2">
            <Input id="pc-setup-link" readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success(t('setup.copied'));
                } catch {
                  toast.error(t('setup.copyFailed'));
                }
              }}
            >
              <Copy className="size-4" />
              {t('setup.copy')}
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{t('setup.expiry')}</p>
        <DialogFooter>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <Send className="size-4" />
            {t('setup.whatsapp')}
          </a>
          <Button onClick={onClose}>{t('done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LinkDialog({ onClose, onSent, errorText }: { onClose: () => void; onSent: () => void; errorText: (code: unknown) => string }) {
  const t = useTranslations('Partner');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await call('/api/partner/clients/link', { method: 'POST', body: JSON.stringify({ email }) });
            setBusy(false);
            if (!r.ok) return setError(errorText(r.body.error));
            onSent();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('link.title')}</DialogTitle>
            <DialogDescription>{t('link.description')}</DialogDescription>
          </DialogHeader>
          <Field id="pc-link-email" label={t('link.email')} type="email" value={email} onChange={setEmail} required />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('link.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RechargeDialog({
  client,
  wallets,
  tokensPerCredit,
  onClose,
  onDone,
  errorText,
}: {
  client: Client;
  wallets: HubData['wallets'];
  tokensPerCredit: number;
  onClose: () => void;
  onDone: () => void;
  errorText: (code: unknown) => string;
}) {
  const t = useTranslations('Partner');
  const [kind, setKind] = useState<'message' | 'ai'>('message');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const available = kind === 'message' ? formatMessageUnits(wallets.message) : formatCredits(wallets.ai, tokensPerCredit);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await call(`/api/partner/clients/${client.id}/transfer`, {
              method: 'POST',
              body: JSON.stringify({ kind, amount, note }),
            });
            setBusy(false);
            if (!r.ok) return setError(errorText(r.body.error));
            toast.success(t('recharge.done', { name: client.name }));
            onDone();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('recharge.title', { name: client.name })}</DialogTitle>
            <DialogDescription>{t('recharge.description')}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">{t('recharge.wallet')}</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {(['message', 'ai'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    kind === k ? 'border-primary bg-primary/5 font-medium' : 'border-border hover:bg-muted'
                  }`}
                >
                  {k === 'message' ? t('recharge.messageWallet') : t('recharge.aiWallet')}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="pc-amount">{kind === 'message' ? t('recharge.amountRupees') : t('recharge.amountCredits')}</Label>
            <Input
              id="pc-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              aria-describedby="pc-amount-hint"
            />
            <p id="pc-amount-hint" className="text-xs text-muted-foreground">
              {t('recharge.available', { amount: available })}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pc-note">{t('recharge.note')}</Label>
            <Input id="pc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('recharge.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PlanDialog({
  client,
  plans,
  discountPct,
  onClose,
  onDone,
  errorText,
}: {
  client: Client;
  plans: Plan[];
  discountPct: number;
  onClose: () => void;
  onDone: () => void;
  errorText: (code: unknown) => string;
}) {
  const t = useTranslations('Partner');
  const format = useFormatter();
  const [planId, setPlanId] = useState(client.planId ?? '');
  const [price, setPrice] = useState(client.monthlyPriceInr == null ? '' : String(client.monthlyPriceInr));
  const [notes, setNotes] = useState(client.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = plans.find((p) => p.id === planId)?.monthlyPriceInr ?? null;
  const priceNum = /^\d+$/.test(price.replace(/[,\s₹]/g, '')) ? Number(price.replace(/[,\s₹]/g, '')) : null;
  const margin = monthlyMargin(priceNum, list, discountPct);
  const inr = (n: number) => format.number(n, { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const planLabel = (p: Plan | undefined) =>
    !p ? t('plan.pick') : p.monthlyPriceInr == null ? p.name : t('plan.planWithPrice', { name: p.name, price: inr(p.monthlyPriceInr) });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const body: Record<string, unknown> = { monthlyPriceInr: price, notes };
            if (planId && planId !== client.planId) body.planId = planId;
            const r = await call(`/api/partner/clients/${client.id}`, { method: 'PATCH', body: JSON.stringify(body) });
            setBusy(false);
            if (!r.ok) return setError(errorText(r.body.error));
            toast.success(t('plan.saved'));
            onDone();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('plan.title', { name: client.name })}</DialogTitle>
            <DialogDescription>{t('plan.description')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="pc-plan-edit">{t('plan.plan')}</Label>
            <Select value={planId} onValueChange={(v) => setPlanId(v ?? '')}>
              <SelectTrigger id="pc-plan-edit">
                <SelectValue>{planLabel(plans.find((p) => p.id === planId))}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {plans.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {planLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pc-price">{t('plan.yourPrice')}</Label>
            <Input id="pc-price" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} aria-describedby="pc-price-hint" />
            <p id="pc-price-hint" className="text-xs text-muted-foreground">
              {list == null
                ? t('plan.noListPrice')
                : t('plan.cost', { cost: inr(Math.round(list * (1 - discountPct / 100))), pct: discountPct })}
              {margin != null && ` ${t('plan.margin', { margin: inr(margin) })}`}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pc-notes">{t('plan.notes')}</Label>
            <Textarea id="pc-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={3} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('plan.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = 'text',
  required,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} required={required} maxLength={maxLength} />
    </div>
  );
}
