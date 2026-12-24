'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CircleAlert, Loader2, Plus, Rocket, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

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
    if (!draft.name.trim()) list.unshift('Give the form a name.');
    if (!draft.message_body.trim()) list.push('Add the chat message that carries the form.');
    if (draft.message_body.trim().length > LIMITS.messageBody) list.push(`Keep the chat message to ${LIMITS.messageBody} characters.`);
    if (!draft.button_label.trim()) list.push('Add a label for the chat button.');
    if (draft.button_label.trim().length > LIMITS.buttonLabel) list.push(`Keep the chat button to ${LIMITS.buttonLabel} characters.`);
    return list;
  }, [def, draft.name, draft.message_body, draft.button_label]);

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
    const label = FORM_FIELD_TYPES.find((t) => t.type === type)?.label ?? 'Question';
    setDef({
      fields: [
        ...def.fields,
        {
          key: nextFieldKey(def.fields),
          type,
          label: type === 'opt_in' ? 'I agree to be contacted on WhatsApp' : label,
          required: type !== 'opt_in',
          options: hasOptions(type) ? ['Option 1', 'Option 2'] : undefined,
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
      toast.error("Couldn't save the form. Check the highlighted fields and try again.");
      return false;
    }
    onSaved();
    return true;
  }

  async function publish() {
    if (errors.length) {
      toast.error('Fix the items listed above first.');
      return;
    }
    if (dirty && !(await save())) return;
    setPublishing(true);
    try {
      const res = await fetch(`/api/forms/${form.id}/publish`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) toast.error(body.error ?? "Couldn't publish the form.");
      else toast.success('Published. You can send it from any chat.');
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
              ? `Published ${form.published_at ? new Date(form.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}. Ready to send from any chat.`
              : form.status === 'published'
                ? 'You have changes that aren\u2019t on WhatsApp yet. Publish to update the form.'
                : 'Draft. Publish it to send it in chats.'}
          </p>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={save} disabled={saving || !dirty}>
                {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Save className="size-3.5" aria-hidden />}
                Save
              </Button>
              <Button size="sm" onClick={publish} disabled={publishing || (!dirty && !needsPublish)}>
                {publishing ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Rocket className="size-3.5" aria-hidden />}
                {form.status === 'published' ? 'Publish changes' : 'Publish'}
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
            <CardTitle className="text-base">About the form</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="form-name">Name (only your team sees this)</Label>
              <Input id="form-name" value={draft.name} maxLength={60} disabled={disabled} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="form-category">Type</Label>
              <select id="form-category" className={selectCls} value={draft.category} disabled={disabled} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                {FORM_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-title">Title at the top of the form</Label>
                <Counter value={def.title} max={LIMITS.title} />
              </div>
              <Input id="form-title" value={def.title} disabled={disabled} onChange={(e) => setDef({ title: e.target.value })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="form-intro">Intro text (optional)</Label>
              <Textarea id="form-intro" rows={2} value={def.intro} disabled={disabled} onChange={(e) => setDef({ intro: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Questions</CardTitle>
            <CardDescription>Up to {LIMITS.fields}. Choose where each answer is saved on the contact.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {def.fields.map((f, i) => {
              const target = f.target ?? '';
              const linked = typeof target === 'string' && target.startsWith('custom:') ? customTargets.find((c) => `custom:${c.id}` === target) : undefined;
              return (
                <div key={f.key} className="space-y-3 rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Question type"
                      className={cn(selectCls, 'w-auto')}
                      value={f.type}
                      disabled={disabled}
                      onChange={(e) => {
                        const type = e.target.value as FormFieldType;
                        setField(i, { type, options: hasOptions(type) ? (f.options?.length ? f.options : ['Option 1', 'Option 2']) : undefined });
                      }}
                    >
                      {FORM_FIELD_TYPES.map((t) => (
                        <option key={t.type} value={t.type}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                      Required
                      <Switch checked={f.required} disabled={disabled} onCheckedChange={(v) => setField(i, { required: v })} aria-label="Required" />
                    </label>
                    {canEdit && (
                      <div className="flex">
                        <Button variant="ghost" size="sm" className="size-8 p-0" onClick={() => moveField(i, -1)} disabled={i === 0} aria-label="Move up">
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" className="size-8 p-0" onClick={() => moveField(i, 1)} disabled={i === def.fields.length - 1} aria-label="Move down">
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="size-8 p-0 text-muted-foreground hover:text-red-600"
                          onClick={() => setDef({ fields: def.fields.filter((_, j) => j !== i) })}
                          aria-label="Remove question"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={`label-${f.key}`}>Label</Label>
                      <Counter value={f.label} max={LIMITS.label[f.type]} />
                    </div>
                    <Input id={`label-${f.key}`} value={f.label} disabled={disabled} onChange={(e) => setField(i, { label: e.target.value })} />
                  </div>

                  {!hasOptions(f.type) && f.type !== 'opt_in' && (
                    <div className="space-y-1.5">
                      <Label htmlFor={`helper-${f.key}`}>Hint under the field (optional)</Label>
                      <Input id={`helper-${f.key}`} value={f.helper ?? ''} maxLength={LIMITS.helper} disabled={disabled} onChange={(e) => setField(i, { helper: e.target.value })} />
                    </div>
                  )}

                  {hasOptions(f.type) && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`options-${f.key}`}>Options, one per line</Label>
                        {linked && HAS_CHOICES.includes(linked.type) && linked.choices.length > 0 && canEdit && (
                          <button type="button" className="text-xs text-primary hover:underline" onClick={() => setField(i, { options: linked.choices })}>
                            Use the options of {linked.name}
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
                    <Label htmlFor={`target-${f.key}`}>Save the answer to</Label>
                    <select
                      id={`target-${f.key}`}
                      className={selectCls}
                      value={target}
                      disabled={disabled}
                      onChange={(e) => setField(i, { target: (e.target.value || null) as FormField['target'] })}
                    >
                      <option value="">Only keep it with the response</option>
                      <option value="name">Contact name (if we don&apos;t have it)</option>
                      <option value="email">Contact email</option>
                      {customTargets.length > 0 && (
                        <optgroup label="Your fields">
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
                {FORM_FIELD_TYPES.map((t) => (
                  <Button key={t.type} variant="outline" size="sm" onClick={() => addField(t.type)} title={t.hint}>
                    <Plus className="size-3.5" aria-hidden />
                    {t.label}
                  </Button>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-submit">Submit button</Label>
                <Counter value={def.submit_label} max={LIMITS.submit} />
              </div>
              <Input id="form-submit" value={def.submit_label} disabled={disabled} onChange={(e) => setDef({ submit_label: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Chat message</CardTitle>
            <CardDescription>What the customer sees in the chat, with a button that opens the form.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-message">Message</Label>
                <Counter value={draft.message_body} max={LIMITS.messageBody} />
              </div>
              <Textarea id="form-message" rows={3} value={draft.message_body} disabled={disabled} onChange={(e) => setDraft({ ...draft, message_body: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="form-button">Button</Label>
                <Counter value={draft.button_label} max={LIMITS.buttonLabel} />
              </div>
              <Input id="form-button" value={draft.button_label} disabled={disabled} onChange={(e) => setDraft({ ...draft, button_label: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">After someone submits</CardTitle>
            <CardDescription>Answers always appear in the chat and in Responses.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="form-tag">Add tag</Label>
              <select
                id="form-tag"
                className={selectCls}
                value={draft.on_submit_tag_id ?? ''}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, on_submit_tag_id: e.target.value || null })}
              >
                <option value="">No tag</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="form-outcome">Set lead outcome</Label>
              <select
                id="form-outcome"
                className={selectCls}
                value={draft.on_submit_disposition_id ?? ''}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, on_submit_disposition_id: e.target.value || null })}
              >
                <option value="">Leave as is</option>
                {(dispositions ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="form-thanks">Thank-you reply (optional)</Label>
              <Textarea
                id="form-thanks"
                rows={2}
                maxLength={1000}
                placeholder="Thanks! We'll confirm your visit shortly."
                value={draft.thank_you_text}
                disabled={disabled}
                onChange={(e) => setDraft({ ...draft, thank_you_text: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="lg:sticky lg:top-4">
        <p className="mb-2 text-center text-xs text-muted-foreground">Preview on a phone</p>
        <FormPreview def={def} messageBody={draft.message_body} buttonLabel={draft.button_label} />
      </div>
    </div>
  );
}
