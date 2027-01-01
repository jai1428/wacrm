'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Download, Loader2, Megaphone, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';

import { TemplateChoiceEditor, missingParams, toChoice, type TemplateRow } from '@/components/integrations/template-choice';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { TemplateChoice } from '@/lib/integrations/inbound';
import { CONTACT_KEYS, humanizeKey } from '@/lib/lead-ads/leads';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface PageInfo {
  pageId: string;
  name: string | null;
  connected: boolean;
  leadgenAt: string | null;
  leadgenError: string | null;
}

interface Question {
  key: string;
  label?: string | null;
}

interface Form {
  id: string;
  formId: string;
  name: string | null;
  status: string | null;
  questions: Question[];
  enabled: boolean;
  tagNames: string[];
  fieldMap: Record<string, string>;
  template: TemplateChoice | null;
  leadsReceived: number;
  lastLeadAt: string | null;
  importedAt: string | null;
}

interface RecentLead {
  id: string;
  form_id: string;
  name: string | null;
  phone: string | null;
  campaign_name: string | null;
  platform: string | null;
  status: 'ok' | 'partial' | 'no_phone' | 'error' | 'off';
  message: string | null;
  via: 'webhook' | 'poll' | 'import';
  lead_time: string;
}

interface State {
  page: PageInfo | null;
  forms: Form[];
  recent: RecentLead[];
}

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const STATUS_STYLE: Record<RecentLead['status'], string> = {
  ok: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  partial: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  no_phone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  error: 'bg-red-500/10 text-red-700 dark:text-red-400',
  off: 'bg-muted text-muted-foreground',
};

/** Facebook and Instagram lead forms on the connected Page (roadmap #72). */
export function LeadAdsCard({ accountId }: { accountId: string }) {
  const t = useTranslations('LeadAds');
  const format = useFormatter();
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState<'connect' | 'sync' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [fields, setFields] = useState<{ id: string; field_name: string }[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);

  const load = useCallback(async () => {
    const res = await fetch('/api/lead-ads');
    if (res.ok) setState((await res.json()) as State);
    else setState({ page: null, forms: [], recent: [] });
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
    const db = createClient();
    db.from('custom_fields')
      .select('id, field_name')
      .eq('account_id', accountId)
      .eq('entity', 'contact')
      .order('position')
      .then(({ data }) => setFields((data ?? []) as { id: string; field_name: string }[]));
    db.from('message_templates')
      .select('id, name, language, body_text')
      .eq('status', 'APPROVED')
      .order('name')
      .then(({ data }) => setTemplates((data ?? []) as TemplateRow[]));
  }, [accountId, load]);

  async function post(action: 'connect' | 'sync') {
    setBusy(action);
    try {
      const res = await fetch('/api/lead-ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json().catch(() => ({}))) as State & { formsError?: string | null; error?: string };
      if (!res.ok) {
        toast.error(body.error === 'no_page' ? t('noPageToast') : t('failed'));
        return;
      }
      setState(body);
      if (body.page?.leadgenError) toast.error(body.page.leadgenError);
      else if (body.formsError) toast.error(body.formsError);
      else toast.success(action === 'connect' ? t('connected') : t('refreshed'));
    } finally {
      setBusy(null);
    }
  }

  async function save(form: Form, patch: Partial<Form>) {
    const next = { ...form, ...patch };
    const res = await fetch(`/api/lead-ads/forms/${form.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: next.enabled, tagNames: next.tagNames, fieldMap: next.fieldMap, template: next.template }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(body.error === 'template_not_approved' ? t('templateNotApproved') : t('saveFailed'));
      return false;
    }
    setState((s) => (s ? { ...s, forms: s.forms.map((f) => (f.id === form.id ? next : f)) } : s));
    return true;
  }

  async function importPast(form: Form) {
    setImporting(form.id);
    let total = 0;
    try {
      for (let i = 0; i < 20; i++) {
        const res = await fetch(`/api/lead-ads/forms/${form.id}/import`, { method: 'POST' });
        const body = (await res.json().catch(() => ({}))) as { ok?: boolean; added?: number; done?: boolean; error?: string };
        if (!res.ok || !body.ok) {
          toast.error(body.error && body.error.length > 20 ? body.error : t('importFailed'));
          return;
        }
        total += body.added ?? 0;
        if (body.done) break;
      }
      toast.success(t('imported', { count: total }));
      await load();
    } finally {
      setImporting(null);
    }
  }

  const formName = (id: string) => state?.forms.find((f) => f.formId === id)?.name ?? id;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!state ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{t('loading')}</p>
        ) : !state.page || !state.page.connected ? (
          <div className="rounded-md border border-dashed p-4 text-sm">
            <p className="font-medium text-foreground">{t('noPage')}</p>
            <p className="mt-1 text-muted-foreground">{t('noPageHint')}</p>
            <Link href="/settings?tab=messenger" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'mt-3' })}>
              {t('connectPage')}
            </Link>
          </div>
        ) : !state.page.leadgenAt ? (
          <div className="rounded-md border p-4 text-sm">
            <p className="font-medium text-foreground">{t('turnOnTitle', { page: state.page.name ?? state.page.pageId })}</p>
            <p className="mt-1 text-muted-foreground">{t('turnOnHint')}</p>
            {state.page.leadgenError && <p className="mt-2 text-red-600 dark:text-red-400">{state.page.leadgenError}</p>}
            <Button size="sm" className="mt-3" onClick={() => post('connect')} disabled={busy !== null}>
              {busy === 'connect' && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
              {t('turnOn')}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="text-muted-foreground">
                <span className="mr-1.5 inline-block size-2 rounded-full bg-emerald-500 align-middle" aria-hidden />
                {t('receiving', { page: state.page.name ?? state.page.pageId })}
              </p>
              <Button size="sm" variant="outline" onClick={() => post('sync')} disabled={busy !== null}>
                {busy === 'sync' ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
                {t('refreshForms')}
              </Button>
            </div>

            {state.forms.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">{t('noForms')}</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {state.forms.map((form) => (
                  <FormItem
                    key={form.id}
                    form={form}
                    open={open === form.id}
                    onToggleOpen={() => setOpen(open === form.id ? null : form.id)}
                    fields={fields}
                    templates={templates}
                    importing={importing === form.id}
                    onImport={() => importPast(form)}
                    onSave={(patch) => save(form, patch)}
                    when={when}
                  />
                ))}
              </ul>
            )}

            <div>
              <h3 className="text-sm font-medium text-foreground">{t('recent')}</h3>
              {state.recent.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">{t('recentEmpty')}</p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1.5 pr-3 font-normal">{t('colWhen')}</th>
                        <th className="py-1.5 pr-3 font-normal">{t('colLead')}</th>
                        <th className="py-1.5 pr-3 font-normal">{t('colForm')}</th>
                        <th className="py-1.5 pr-3 font-normal">{t('colStatus')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {state.recent.map((l) => (
                        <tr key={l.id}>
                          <td className="whitespace-nowrap py-2 pr-3 text-xs text-muted-foreground">{when(l.lead_time)}</td>
                          <td className="py-2 pr-3">
                            <span className="text-foreground">{l.name || l.phone || '—'}</span>
                            {l.name && l.phone && <span className="block text-xs text-muted-foreground">{l.phone}</span>}
                          </td>
                          <td className="py-2 pr-3 text-xs text-muted-foreground">
                            {formName(l.form_id)}
                            {l.campaign_name && <span className="block">{l.campaign_name}</span>}
                          </td>
                          <td className="py-2 pr-3">
                            <span className={cn('rounded-full px-2 py-0.5 text-xs', STATUS_STYLE[l.status])} title={l.message ?? undefined}>
                              {t(`status.${l.status}`)}
                            </span>
                            {l.via === 'import' && <span className="ml-1.5 text-xs text-muted-foreground">{t('viaImport')}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              {t.rich('ownSystem', {
                link: (chunks) => (
                  <Link href="/settings?tab=api" className="text-primary hover:underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function FormItem({
  form,
  open,
  onToggleOpen,
  fields,
  templates,
  importing,
  onImport,
  onSave,
  when,
}: {
  form: Form;
  open: boolean;
  onToggleOpen: () => void;
  fields: { id: string; field_name: string }[];
  templates: TemplateRow[];
  importing: boolean;
  onImport: () => void;
  onSave: (patch: Partial<Form>) => Promise<boolean>;
  when: (iso: string) => string;
}) {
  const t = useTranslations('LeadAds');
  const [tags, setTags] = useState(form.tagNames.join(', '));
  const [fieldMap, setFieldMap] = useState<Record<string, string>>(form.fieldMap);
  const [greet, setGreet] = useState(Boolean(form.template));
  const [template, setTemplate] = useState<TemplateChoice | null>(form.template);
  const [saving, setSaving] = useState(false);
  const archived = (form.status ?? '').toUpperCase() === 'ARCHIVED';
  const questions = form.questions.filter((q) => !CONTACT_KEYS.has(q.key.toLowerCase()));
  const paths = [
    { path: 'name', value: t('varName') },
    { path: 'phone', value: t('varPhone') },
    { path: 'email', value: t('varEmail') },
    { path: 'city', value: t('varCity') },
    { path: 'form_name', value: form.name ?? '' },
    { path: 'campaign_name', value: t('varCampaign') },
    { path: 'ad_name', value: t('varAd') },
    ...questions.map((q) => ({ path: q.key, value: q.label || humanizeKey(q.key) })),
  ];

  async function submit() {
    if (greet && template && missingParams(template, templates) > 0) {
      toast.error(t('fillVariables'));
      return;
    }
    setSaving(true);
    const ok = await onSave({
      tagNames: tags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      fieldMap,
      template: greet ? template : null,
    });
    setSaving(false);
    if (ok) toast.success(t('saved'));
  }

  return (
    <li className="p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onToggleOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
          {open ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{form.name ?? form.formId}</span>
            <span className="block text-xs text-muted-foreground">
              {archived ? t('archived') : t('active')} · {t('received', { count: form.leadsReceived })}
              {form.lastLeadAt ? ` · ${t('lastLead', { when: when(form.lastLeadAt) })}` : ''}
              {form.template ? ` · ${t('greetingOn')}` : ''}
            </span>
          </span>
        </button>
        <Button size="sm" variant="outline" onClick={onImport} disabled={importing}>
          {importing ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />}
          {importing ? t('importing') : form.importedAt ? t('importAgain') : t('import')}
        </Button>
        <div className="flex items-center gap-2">
          <Switch id={`form-on-${form.id}`} checked={form.enabled} onCheckedChange={(v) => void onSave({ enabled: v })} aria-label={t('bringIn')} />
          <Label htmlFor={`form-on-${form.id}`} className="text-xs text-muted-foreground">
            {form.enabled ? t('on') : t('off')}
          </Label>
        </div>
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t pt-4">
          <div className="space-y-1.5">
            <Label htmlFor={`tags-${form.id}`}>{t('tags')}</Label>
            <Input id={`tags-${form.id}`} name={`lead-form-tags-${form.id}`} autoComplete="off" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('tagsPlaceholder')} />
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">{t('answers')}</p>
            <p className="text-xs text-muted-foreground">{t('answersHint')}</p>
            {questions.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('noQuestions')}</p>
            ) : (
              <div className="space-y-2">
                {questions.map((q) => (
                  <div key={q.key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-center">
                    <span className="text-sm text-foreground">{q.label || humanizeKey(q.key)}</span>
                    <select
                      aria-label={t('saveTo', { question: q.label || humanizeKey(q.key) })}
                      className={selectCls}
                      value={fieldMap[q.key] ?? ''}
                      onChange={(e) => {
                        const next = { ...fieldMap };
                        if (e.target.value) next[q.key] = e.target.value;
                        else delete next[q.key];
                        setFieldMap(next);
                      }}
                    >
                      <option value="">{t('notesOnly')}</option>
                      {fields.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.field_name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
            {fields.length === 0 && questions.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t.rich('noFields', {
                  link: (chunks) => (
                    <Link href="/settings?tab=fields" className="text-primary hover:underline">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Switch
                id={`greet-${form.id}`}
                checked={greet}
                onCheckedChange={(v) => {
                  setGreet(v);
                  if (v && !template && templates[0]) setTemplate(toChoice(templates[0]));
                }}
                disabled={templates.length === 0}
              />
              <Label htmlFor={`greet-${form.id}`}>{t('greet')}</Label>
            </div>
            <p className="text-xs text-muted-foreground">{templates.length === 0 ? t('noTemplates') : t('greetHint')}</p>
            {greet && template && (
              <TemplateChoiceEditor idPrefix={`lead-${form.id}`} value={template} templates={templates} paths={paths} bookingFields={false} onChange={setTemplate} />
            )}
          </div>

          <Button size="sm" onClick={submit} disabled={saving}>
            {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {t('save')}
          </Button>
        </div>
      )}
    </li>
  );
}
