'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download, Globe, Loader2, ShieldCheck, Timer, Trash2 } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { hasMinRole } from '@/lib/auth/roles';
import { MEDIA_RETENTION_OPTIONS, MESSAGE_RETENTION_OPTIONS, type SecuritySettings } from '@/lib/security/settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
import { SettingsPanelHead } from './settings-panel-head';
import { PartnerAccessCard } from './partner-access-card';

interface Loaded {
  settings: SecuritySettings;
  role: string;
  ip: string | null;
}

type ApiError = { error?: string; invalid?: string[]; max?: number };

/** Settings → Privacy & security (roadmap #38). Owners and admins. */
export function PrivacyPanel() {
  const t = useTranslations('Privacy');
  const { accountRole } = useAuth();
  const isAdmin = !!accountRole && hasMinRole(accountRole, 'admin');
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/account/security').catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    setData((await res.json()) as Loaded);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void (async () => {
      await load();
    })();
  }, [isAdmin, load]);

  const errorText = useCallback(
    (body: ApiError) => {
      switch (body.error) {
        case 'invalid_ips':
          return t('errors.invalid_ips', { list: (body.invalid ?? []).join(', ') });
        case 'too_many_ips':
          return t('errors.too_many_ips', { max: body.max ?? 50 });
        case 'ips_needed':
        case 'two_step_first':
        case 'owner_only':
        case 'bad_retention':
        case 'confirm_mismatch':
          return t(`errors.${body.error}`);
        default:
          return t('errors.save_failed');
      }
    },
    [t],
  );

  /** Save part of the settings; returns true when it worked. */
  const save = useCallback(
    async (patch: Record<string, unknown>) => {
      const res = await fetch('/api/account/security', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }).catch(() => null);
      const body = ((await res?.json().catch(() => ({}))) ?? {}) as ApiError & { settings?: SecuritySettings };
      if (!res?.ok || !body.settings) {
        toast.error(errorText(body));
        return false;
      }
      setData((d) => (d ? { ...d, settings: body.settings! } : d));
      toast.success(t('saved'));
      return true;
    },
    [errorText, t],
  );

  return (
    <section className="max-w-2xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      {!isAdmin ? (
        <p className="text-sm text-muted-foreground">{t('adminsOnly')}</p>
      ) : failed ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : !data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={t('loading')} />
      ) : (
        <div className="space-y-4">
          <PartnerAccessCard />
          <TwoStepRequired settings={data.settings} save={save} />
          <AllowedIps data={data} save={save} />
          <Retention settings={data.settings} save={save} />
          <ExportData />
          {data.role === 'owner' && <DeleteWorkspace settings={data.settings} onChange={load} errorText={errorText} />}
        </div>
      )}
    </section>
  );
}

type Save = (patch: Record<string, unknown>) => Promise<boolean>;

function TwoStepRequired({ settings, save }: { settings: SecuritySettings; save: Save }) {
  const t = useTranslations('Privacy.twoStep');
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <ShieldCheck className="size-4 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-4">
        <Label htmlFor="require-two-step" className="text-sm font-normal text-muted-foreground">
          {t('label')}
        </Label>
        <Switch
          id="require-two-step"
          checked={settings.require_two_step}
          disabled={busy}
          onCheckedChange={async (v) => {
            setBusy(true);
            await save({ require_two_step: v });
            setBusy(false);
          }}
        />
      </CardContent>
    </Card>
  );
}

function AllowedIps({ data, save }: { data: Loaded; save: Save }) {
  const t = useTranslations('Privacy.ips');
  const { settings, role, ip } = data;
  const isOwner = role === 'owner';
  const [text, setText] = useState(settings.ip_rules.join('\n'));
  const [enabled, setEnabled] = useState(settings.ip_rules_enabled);
  const [forApi, setForApi] = useState(settings.ip_rules_for_api_keys);
  const [busy, setBusy] = useState(false);
  const dirty =
    text.trim() !== settings.ip_rules.join('\n') ||
    enabled !== settings.ip_rules_enabled ||
    forApi !== settings.ip_rules_for_api_keys;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Globe className="size-4 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="ip-enabled" className="text-sm font-normal text-muted-foreground">
            {t('enabled')}
          </Label>
          <Switch id="ip-enabled" checked={enabled} disabled={!isOwner} onCheckedChange={setEnabled} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ip-rules">{t('listLabel')}</Label>
          <Textarea
            id="ip-rules"
            rows={4}
            value={text}
            disabled={!isOwner}
            onChange={(e) => setText(e.target.value)}
            placeholder={'203.0.113.24\n198.51.100.0/24'}
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">{t('listHint')}</p>
        </div>
        {ip && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{t('yourIp')}</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{ip}</code>
            {isOwner && !text.split(/[\n,]+/).map((s) => s.trim()).includes(ip) && (
              <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setText((v) => (v.trim() ? `${v.trim()}\n${ip}` : ip))}>
                {t('addMine')}
              </Button>
            )}
          </div>
        )}
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="ip-api" className="text-sm font-normal text-muted-foreground">
            {t('forApi')}
          </Label>
          <Switch id="ip-api" checked={forApi} disabled={!isOwner} onCheckedChange={setForApi} />
        </div>
        <p className="text-xs text-muted-foreground">{isOwner ? t('ownerNote') : t('ownerOnly')}</p>
        {isOwner && (
          <Button
            disabled={!dirty || busy}
            onClick={async () => {
              setBusy(true);
              const ok = await save({ ip_rules: text, ip_rules_enabled: enabled, ip_rules_for_api_keys: forApi });
              setBusy(false);
              if (!ok) return;
            }}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t('save')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Retention({ settings, save }: { settings: SecuritySettings; save: Save }) {
  const t = useTranslations('Privacy.retention');
  const label = (days: number | null) => (days ? t('days', { count: days }) : t('forever'));

  const picker = (id: string, value: number | null, options: readonly number[], field: string, title: string) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{title}</Label>
      <Select
        value={value ? String(value) : 'off'}
        onValueChange={(v) => {
          if (v) void save({ [field]: v === 'off' ? null : Number(v) });
        }}
      >
        <SelectTrigger id={id} className="w-full sm:w-64">
          <SelectValue>{label(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="off">{t('forever')}</SelectItem>
          {options.map((d) => (
            <SelectItem key={d} value={String(d)}>
              {label(d)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Timer className="size-4 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        {picker('keep-messages', settings.message_retention_days, MESSAGE_RETENTION_OPTIONS, 'message_retention_days', t('messages'))}
        {picker('keep-media', settings.media_retention_days, MEDIA_RETENTION_OPTIONS, 'media_retention_days', t('media'))}
        <p className="text-xs text-muted-foreground sm:col-span-2">{t('hint')}</p>
      </CardContent>
    </Card>
  );
}

function ExportData() {
  const t = useTranslations('Privacy.export');
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const res = await fetch('/api/account/export');
      if (!res.ok) {
        toast.error(res.status === 429 ? t('tooSoon') : t('failed'));
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'metawox-export.zip';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Download className="size-4 text-primary" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={download} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {busy ? t('preparing') : t('button')}
        </Button>
      </CardContent>
    </Card>
  );
}

function DeleteWorkspace({
  settings,
  onChange,
  errorText,
}: {
  settings: SecuritySettings;
  onChange: () => Promise<void>;
  errorText: (body: ApiError) => string;
}) {
  const t = useTranslations('Privacy.delete');
  const format = useFormatter();
  const { account } = useAuth();
  const accountName = account?.name ?? null;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const scheduled = settings.deletion_scheduled_for;

  async function call(method: 'POST' | 'DELETE') {
    setBusy(true);
    const res = await fetch('/api/account/deletion', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'POST' ? JSON.stringify({ confirm: typed }) : undefined,
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(errorText(((await res?.json().catch(() => ({}))) ?? {}) as ApiError));
      return;
    }
    setOpen(false);
    setTyped('');
    toast.success(method === 'POST' ? t('scheduledToast') : t('cancelledToast'));
    await onChange();
  }

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Trash2 className="size-4 text-destructive" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('desc')}</CardDescription>
      </CardHeader>
      <CardContent>
        {scheduled ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-destructive">
              {t('scheduled', { date: format.dateTime(new Date(scheduled), { dateStyle: 'long' }) })}
            </p>
            <Button variant="outline" onClick={() => call('DELETE')} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('cancel')}
            </Button>
          </div>
        ) : (
          <Button variant="destructive" onClick={() => setOpen(true)}>
            {t('button')}
          </Button>
        )}
      </CardContent>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          if (!next) setTyped('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('dialogTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('dialogDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-confirm">{t('typeName', { name: accountName ?? '' })}</Label>
            <Input id="delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('keep')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => call('POST')}
              disabled={busy || !accountName || typed.trim() !== accountName.trim()}
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
