'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CircleAlert, Loader2, Plus, Rocket, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatter, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useDispositions } from '@/components/leads/lead-panel';
import { useFieldDefs } from '@/components/custom-fields/use-field-defs';
import { choicesOf, HAS_CHOICES } from '@/lib/custom-fields/field-types';
import {
  FORM_CATEGORIES,
  FORM_FIELD_TYPES,
  hasOptions,
  LIMITS,
  nextFieldKey,
  validateForm,
  type FormDef,
  type FormField,
  type FormFieldType,
} from '@/lib/forms/form-def';
import { hasUnpublishedChanges, type FormRow } from '@/lib/forms/load';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

import { FormPreview } from './form-preview';

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

function Counter({ value, max }: { value: string; max: number }) {
  const n = value.trim().length;
  return <span className={cn('text-[11px] tabular-nums', n > max ? 'text-red-600' : 'text-muted-foreground')}>{n}/{max}</span>;
}

interface Draft {
  name: string;
  category: string;
  definition: FormDef;
  message_body: string;
  button_label: string;
  on_submit_tag_id: string | null;
  on_submit_disposition_id: string | null;
  thank_you_text: string;
}

function toDraft(f: FormRow): Draft {
  return {
    name: f.name,
    category: f.category,
    definition: f.definition,
    message_body: f.message_body,
    button_label: f.button_label,
    on_submit_tag_id: f.on_submit_tag_id,
    on_submit_disposition_id: f.on_submit_disposition_id,
    thank_you_text: f.thank_you_text ?? '',
  };
}

/** Edit a form, see it on a phone, and publish it to WhatsApp. */
export function FormBuilder({ form, canEdit, onSaved }: { form: FormRow; canEdit: boolean; onSaved: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(form));
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const fieldDefs = useFieldDefs('contact', { all: true });
  const dispositions = useDispositions();
  const t = useTranslations('FormBuilder');
  const format = useFormatter();

  useEffect(() => {
    createClient()
      .from('tags')
      .select('id, name')
      .order('name')
      .then(({ data }) => setTags((data ?? []) as { id: string; name: string }[]));
  }, []);

  const def = draft.definition;
  const errors = useMemo(() => {
    const list = validateForm(def);
    if (!draft.name.trim()) list.unshift(t('needName'));
    if (!draft.message_body.trim()) list.push(t('needMessage'));
    if (draft.message_body.trim().length > LIMITS.messageBody) list.push(t('messageTooLong', { max: LIMITS.messageBody }));
    if (!draft.button_label.trim()) list.push(t('needButton'));
    if (draft.button_label.trim().length > LIMITS.buttonLabel) list.push(t('buttonTooLong', { max: LIMITS.buttonLabel }));
    return list;
  }, [def, draft.name, draft.message_body, draft.button_label, t]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(form));
  const needsPublish = form.status !== 'published' || hasUnpublishedChanges(form);

  const setDef = (patch: Partial<FormDef>) => setDraft((d) => ({ ...d, definition: { ...d.definition, ...patch } }));
  const setField = (i: number, patch: Partial<FormField>) =>
    setDef({ fields: def.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const moveField = (i: number, by: -1 | 1) => {
    const list = [...def.fields];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setDef({ fields: list });
  };
  const addField = (type: FormFieldType) => {
    const label = t(`types.${type}.label`);
    setDef({
      fields: [
        ...def.fields,
        {
          key: nextFieldKey(def.fields),
          type,
          label: type === 'opt_in' ? t('consentLabel') : label,
          required: type !== 'opt_in',
          options: hasOptions(type) ? [t('option', { n: 1 }), t('option', { n: 2 })] : undefined,
          target: null,
        },
      ],
    });
  };

  async function save(): Promise<boolean> {
    setSaving(true);
    const { error } = await createClient()
      .from('wa_forms')
      .update({
        name: draft.name.trim(),
        category: draft.category,
        definition: draft.definition,
        message_body: draft.message_body.trim(),
        button_label: draft.button_label.trim(),
        on_submit_tag_id: draft.on_submit_tag_id,
        on_submit_disposition_id: draft.on_submit_disposition_id,
        thank_you_text: draft.thank_you_text.trim() || null,
      })
      .eq('id', form.id);
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return false;
    }
    onSaved();
    return true;
  }

  async function publish() {
    if (errors.length) {
      toast.error(t('fixFirst'));
      return;
    }
    if (dirty && !(await save())) return;
    setPublishing(true);
    try {
      const res = await fetch(`/api/forms/${form.id}/publish`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) toast.error(body.error ?? t('publishFailed'));
      else toast.success(t('published'));
    } finally {
      setPublishing(false);
      onSaved();
    }
  }

  const customTargets = (fieldDefs ?? []).map((f) => ({ id: f.id, name: f.field_name, type: f.field_type, choices: choicesOf(f) }));
  const disabled = !canEdit;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="space-y-5">
        {/* Status and actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
          <p className="text-sm text-muted-foreground">
            {form.status === 'published' && !needsPublish && !dirty
              ? t('statusPublished', { date: form.published_at ? format.dateTime(new Date(form.published_at), { day: 'numeric', month: 'short' }) : '' })
              : form.status === 'published'
                ? t('statusChanged')
                : t('statusDraft')}
          </p>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={save} disabled={saving || !dirty}>
                {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Save className="size-3.5" aria-hidden />}
                {t('save')}
              </Button>
              <Button size="sm" onClick={publish} disabled={publishing || (!dirty && !needsPublish)}>
                {publishing ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Rocket className="size-3.5" aria-hidden />}
                {form.status === 'published' ? t('publishChanges') : t('publish')}
              </Button>
            </div>
          )}
        </div>

        {form.last_error && (
          <p className="flex items-start gap-2 rounded-md bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {form.last_error}
          </p>
        )}
        {canEdit && errors.length > 0 && (
          <ul className="space-y-1 rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('about')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="form-name">{t('name')}</Label>
              <Input id="form-name" value={draft.name} maxLength={60} disabled={disabled} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="form-category">{t('type')}</Label>
              <select id="form-category" className={selectCls} value={draft.category} disabled={disabled} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                {FORM_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t(`categories.${c.id}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-title">{t('formTitle')}</Label>
                <Counter value={def.title} max={LIMITS.title} />
              </div>
              <Input id="form-title" value={def.title} disabled={disabled} onChange={(e) => setDef({ title: e.target.value })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="form-intro">{t('intro')}</Label>
              <Textarea id="form-intro" rows={2} value={def.intro} disabled={disabled} onChange={(e) => setDef({ intro: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('questions')}</CardTitle>
            <CardDescription>{t('questionsDesc', { max: LIMITS.fields })}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {def.fields.map((f, i) => {
              const target = f.target ?? '';
              const linked = typeof target === 'string' && target.startsWith('custom:') ? customTargets.find((c) => `custom:${c.id}` === target) : undefined;
              return (
                <div key={f.key} className="space-y-3 rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={t('questionType')}
                      className={cn(selectCls, 'w-auto')}
                      value={f.type}
                      disabled={disabled}
                      onChange={(e) => {
                        const type = e.target.value as FormFieldType;
                        setField(i, { type, options: hasOptions(type) ? (f.options?.length ? f.options : [t('option', { n: 1 }), t('option', { n: 2 })]) : undefined });
                      }}
                    >
                      {FORM_FIELD_TYPES.map((ft) => (
                        <option key={ft.type} value={ft.type}>
                          {t(`types.${ft.type}.label`)}
                        </option>
                      ))}
                    </select>
                    <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                      {t('required')}
                      <Switch checked={f.required} disabled={disabled} onCheckedChange={(v) => setField(i, { required: v })} aria-label={t('required')} />
                    </label>
                    {canEdit && (
                      <div className="flex">
                        <Button variant="ghost" size="sm" className="size-8 p-0" onClick={() => moveField(i, -1)} disabled={i === 0} aria-label={t('moveUp')}>
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" className="size-8 p-0" onClick={() => moveField(i, 1)} disabled={i === def.fields.length - 1} aria-label={t('moveDown')}>
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-8 p-0 text-muted-foreground hover:text-red-600"
                          onClick={() => setDef({ fields: def.fields.filter((_, j) => j !== i) })}
                          aria-label={t('removeQuestion')}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={`label-${f.key}`}>{t('label')}</Label>
                      <Counter value={f.label} max={LIMITS.label[f.type]} />
                    </div>
                    <Input id={`label-${f.key}`} value={f.label} disabled={disabled} onChange={(e) => setField(i, { label: e.target.value })} />
                  </div>

                  {!hasOptions(f.type) && f.type !== 'opt_in' && (
                    <div className="space-y-1.5">
                      <Label htmlFor={`helper-${f.key}`}>{t('hint')}</Label>
                      <Input id={`helper-${f.key}`} value={f.helper ?? ''} maxLength={LIMITS.helper} disabled={disabled} onChange={(e) => setField(i, { helper: e.target.value })} />
                    </div>
                  )}

                  {hasOptions(f.type) && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`options-${f.key}`}>{t('options')}</Label>
                        {linked && HAS_CHOICES.includes(linked.type) && linked.choices.length > 0 && canEdit && (
                          <button type="button" className="text-xs text-primary hover:underline" onClick={() => setField(i, { options: linked.choices })}>
                            {t('useOptionsOf', { name: linked.name })}
                          </button>
                        )}
                      </div>
                      <Textarea
                        id={`options-${f.key}`}
                        rows={3}
                        value={(f.options ?? []).join('\n')}
                        disabled={disabled}
                        onChange={(e) => setField(i, { options: e.target.value.split('\n') })}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor={`target-${f.key}`}>{t('saveTo')}</Label>
                    <select
                      id={`target-${f.key}`}
                      className={selectCls}
                      value={target}
                      disabled={disabled}
                      onChange={(e) => setField(i, { target: (e.target.value || null) as FormField['target'] })}
                    >
                      <option value="">{t('onlyResponse')}</option>
                      <option value="name">{t('contactName')}</option>
                      <option value="email">{t('contactEmail')}</option>
                      {customTargets.length > 0 && (
                        <optgroup label={t('yourFields')}>
                          {customTargets.map((c) => (
                            <option key={c.id} value={`custom:${c.id}`}>
                              {c.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                </div>
              );
            })}

            {canEdit && def.fields.length < LIMITS.fields && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {FORM_FIELD_TYPES.map((ft) => (
                  <Button key={ft.type} variant="outline" size="sm" onClick={() => addField(ft.type)} title={t(`types.${ft.type}.hint`)}>
                    <Plus className="size-3.5" aria-hidden />
                    {t(`types.${ft.type}.label`)}
                  </Button>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-submit">{t('submitButton')}</Label>
                <Counter value={def.submit_label} max={LIMITS.submit} />
              </div>
              <Input id="form-submit" value={def.submit_label} disabled={disabled} onChange={(e) => setDef({ submit_label: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('chatMessage')}</CardTitle>
            <CardDescription>{t('chatMessageDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-message">{t('message')}</Label>
                <Counter value={draft.message_body} max={LIMITS.messageBody} />
              </div>
              <Textarea id="form-message" rows={3} value={draft.message_body} disabled={disabled} onChange={(e) => setDraft({ ...draft, message_body: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-button">{t('button')}</Label>
                <Counter value={draft.button_label} max={LIMITS.buttonLabel} />
              </div>
              <Input id="form-button" value={draft.button_label} disabled={disabled} onChange={(e) => setDraft({ ...draft, button_label: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('after')}</CardTitle>
            <CardDescription>{t('afterDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="form-tag">{t('addTag')}</Label>
              <select
                id="form-tag"
                className={selectCls}
                value={draft.on_submit_tag_id ?? ''}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, on_submit_tag_id: e.target.value || null })}
              >
                <option value="">{t('noTag')}</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="form-outcome">{t('outcome')}</Label>
              <select
                id="form-outcome"
                className={selectCls}
                value={draft.on_submit_disposition_id ?? ''}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, on_submit_disposition_id: e.target.value || null })}
              >
                <option value="">{t('leaveAsIs')}</option>
                {(dispositions ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="form-thanks">{t('thanks')}</Label>
              <Textarea
                id="form-thanks"
                rows={2}
                maxLength={1000}
                placeholder={t('thanksPlaceholder')}
                value={draft.thank_you_text}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, thank_you_text: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="lg:sticky lg:top-4">
        <p className="mb-2 text-center text-xs text-muted-foreground">{t('preview')}</p>
        <FormPreview def={def} messageBody={draft.message_body} buttonLabel={draft.button_label} />
      </div>
    </div>
  );
}
