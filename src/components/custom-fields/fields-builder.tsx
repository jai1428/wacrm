'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, EyeOff, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import {
  checkFieldValue,
  choicesOf,
  FIELD_TYPES,
  HAS_CHOICES,
  ROLE_LABELS,
  type FieldDef,
  type FieldEntity,
  type FieldRole,
  type FieldType,
} from '@/lib/custom-fields/field-types';
import { FieldInput } from './field-input';
import { invalidateFieldDefs, useFieldDefs } from './use-field-defs';

const ENTITIES: FieldEntity[] = ['contact', 'deal', 'company'];

interface Draft {
  field_name: string;
  field_type: FieldType;
  choicesText: string;
  help_text: string;
  default_value: string;
  section: string;
  is_required: boolean;
  visible_to: FieldRole;
  show_in_list: boolean;
  show_in_inbox: boolean;
}

const EMPTY_DRAFT: Draft = {
  field_name: '',
  field_type: 'text',
  choicesText: '',
  help_text: '',
  default_value: '',
  section: '',
  is_required: false,
  visible_to: 'viewer',
  show_in_list: false,
  show_in_inbox: true,
};

function toDraft(f: FieldDef): Draft {
  return {
    field_name: f.field_name,
    field_type: f.field_type,
    choicesText: choicesOf(f).join('\n'),
    help_text: f.help_text ?? '',
    default_value: f.default_value ?? '',
    section: f.section ?? '',
    is_required: f.is_required,
    visible_to: f.visible_to,
    show_in_list: f.show_in_list,
    show_in_inbox: f.show_in_inbox,
  };
}

/** Admins shape the fields on leads, deals and companies for their business. */
export function FieldsBuilder({ initialEntity = 'contact' }: { initialEntity?: FieldEntity }) {
  const t = useTranslations('FieldsBuilder');
  const tf = useTranslations('FieldTypes');
  const [entity, setEntity] = useState<FieldEntity>(initialEntity);
  const fields = useFieldDefs(entity, { all: true });
  const [editing, setEditing] = useState<FieldDef | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function move(index: number, dir: -1 | 1) {
    if (!fields) return;
    const a = fields[index];
    const b = fields[index + dir];
    if (!a || !b) return;
    setBusy(true);
    const db = createClient();
    // Positions may tie (older fields); renumber the pair from their index.
    const r1 = await db.from('custom_fields').update({ position: index + dir + 1 }).eq('id', a.id);
    const r2 = r1.error ? r1 : await db.from('custom_fields').update({ position: index + 1 }).eq('id', b.id);
    setBusy(false);
    if (r2.error) toast.error(t('reorderFailed'));
    invalidateFieldDefs();
  }

  async function remove(f: FieldDef) {
    setConfirmDelete(null);
    const { error } = await createClient().from('custom_fields').delete().eq('id', f.id);
    if (error) {
      toast.error(t('deleteFailed'));
      return;
    }
    toast.success(t('deleted', { name: f.field_name }));
    invalidateFieldDefs();
  }


  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={t('recordType')} className="inline-flex rounded-lg border border-border p-0.5">
        {ENTITIES.map((e) => (
          <button
            key={e}
            type="button"
            role="tab"
            aria-selected={entity === e}
            onClick={() => {
              setEntity(e);
              setConfirmDelete(null);
            }}
            className={cn(
              'rounded-md px-3 py-1 text-sm transition-colors',
              entity === e ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tf(`entities.${e}`)}
          </button>
        ))}
      </div>

      {fields === null ? (
        <Loader2 className="size-4 animate-spin text-primary" />
      ) : fields.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
          <p className="text-sm text-foreground">{t('empty', { entity })}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t('emptyHint', { entity })}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {fields.map((f, i) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">
                  {f.field_name}
                  {f.is_required && <span className="text-red-500"> *</span>}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>{tf(`types.${FIELD_TYPES.some((x) => x.type === f.field_type) ? f.field_type : 'text'}.label`)}</span>
                  {f.section && <span>{t('section', { name: f.section })}</span>}
                  {f.visible_to !== 'viewer' && (
                    <span className="inline-flex items-center gap-1">
                      <EyeOff className="size-3" />
                      {tf(`roles.${f.visible_to}`)}
                    </span>
                  )}
                  {entity === 'contact' && f.show_in_list && <span>{t('columnInContacts')}</span>}
                </p>
              </div>
              {confirmDelete === f.id ? (
                <span className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{t('deleteConfirm')}</span>
                  <Button size="sm" variant="outline" className="border-border" onClick={() => setConfirmDelete(null)}>
                    {t('keep')}
                  </Button>
                  <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(f)}>
                    {t('delete')}
                  </Button>
                </span>
              ) : (
                <span className="flex items-center gap-0.5">
                  <Button size="icon-sm" variant="ghost" aria-label={t('moveUp', { name: f.field_name })} disabled={busy || i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={t('moveDown', { name: f.field_name })} disabled={busy || i === fields.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={t('edit', { name: f.field_name })} onClick={() => setEditing(f)}>
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={t('deleteAria', { name: f.field_name })} onClick={() => setConfirmDelete(f.id)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <Button variant="outline" className="border-border" onClick={() => setEditing('new')}>
        <Plus className="size-4" />
        {t('add', { entity })}
      </Button>

      <FieldEditor
        entity={entity}
        field={editing}
        existing={fields ?? []}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function FieldEditor({
  entity,
  field,
  existing,
  onClose,
}: {
  entity: FieldEntity;
  field: FieldDef | 'new' | null;
  existing: FieldDef[];
  onClose: () => void;
}) {
  const { user, accountId } = useAuth();
  const isNew = field === 'new';
  const current = field && field !== 'new' ? field : null;
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset the form whenever a different field (or "new") opens.
  const key = field === null ? null : isNew ? 'new' : current!.id;
  if (key !== openedFor) {
    setOpenedFor(key);
    setDraft(current ? toDraft(current) : EMPTY_DRAFT);
  }

  const sections = useMemo(
    () => [...new Set(existing.map((f) => f.section?.trim()).filter((s): s is string => Boolean(s)))],
    [existing],
  );
  const choices = draft.choicesText
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean);
  const needsChoices = HAS_CHOICES.includes(draft.field_type);
  const preview: FieldDef | null = current
    ? { ...current, field_type: draft.field_type, field_options: { choices } }
    : null;
  const previewField = (preview ?? {
    id: 'preview',
    user_id: '',
    account_id: '',
    field_name: draft.field_name,
    created_at: '',
    entity,
    field_type: draft.field_type,
    field_options: { choices },
    help_text: null,
    default_value: null,
    is_required: false,
    section: null,
    position: 0,
    visible_to: 'viewer',
    show_in_list: false,
    show_in_inbox: true,
  }) as FieldDef;
  const defaultCheck = checkFieldValue(previewField, draft.default_value);
  const nameTaken = existing.some(
    (f) => f.id !== current?.id && f.field_name.trim().toLowerCase() === draft.field_name.trim().toLowerCase(),
  );
  const typeChanged = Boolean(current && current.field_type !== draft.field_type);
  const canSave =
    draft.field_name.trim() !== '' && !nameTaken && (!needsChoices || choices.length > 0) && !defaultCheck.error;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function save() {
    if (!canSave || !accountId || !user) return;
    setSaving(true);
    const row = {
      field_name: draft.field_name.trim(),
      field_type: draft.field_type,
      field_options: needsChoices ? { choices: [...new Set(choices)] } : null,
      help_text: draft.help_text.trim() || null,
      default_value: defaultCheck.value || null,
      section: draft.section.trim() || null,
      is_required: draft.is_required,
      visible_to: draft.visible_to,
      show_in_list: entity === 'contact' ? draft.show_in_list : false,
      show_in_inbox: entity === 'contact' ? draft.show_in_inbox : false,
    };
    const db = createClient();
    const { error } = current
      ? await db.from('custom_fields').update(row).eq('id', current.id)
      : await db.from('custom_fields').insert({
          ...row,
          entity,
          account_id: accountId,
          user_id: user.id,
          position: existing.reduce((m, f) => Math.max(m, f.position), 0) + 1,
        });
    setSaving(false);
    if (error) {
      toast.error(t('saveFailed'));
      return;
    }
    toast.success(current ? t('saved') : t('added'));
    invalidateFieldDefs();
    onClose();
  }

  const t = useTranslations('FieldsBuilder');
  const tf = useTranslations('FieldTypes');

  return (
    <Dialog open={field !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border bg-popover text-popover-foreground sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">{isNew ? t('newTitle', { entity }) : t('editTitle', { name: current?.field_name ?? '' })}</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {isNew ? t('newHint', { entity }) : t('editHint')}
          </DialogDescription>
        </DialogHeader>
        <form
          id="field-editor"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="fe-name">{t('name')}</Label>
            <Input id="fe-name" value={draft.field_name} onChange={(e) => set('field_name', e.target.value)} maxLength={60} placeholder={t('namePlaceholder')} />
            {nameTaken && <p className="text-xs text-red-600 dark:text-red-400">{t('nameTaken')}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fe-type">{t('type')}</Label>
            <select
              id="fe-type"
              value={draft.field_type}
              onChange={(e) => set('field_type', e.target.value as FieldType)}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
            >
              {FIELD_TYPES.map((ft) => (
                <option key={ft.type} value={ft.type}>
                  {tf(`types.${ft.type}.label`)}: {tf(`types.${ft.type}.hint`)}
                </option>
              ))}
            </select>
            {typeChanged && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t('typeChanged')}
              </p>
            )}
          </div>

          {needsChoices && (
            <div className="space-y-1.5">
              <Label htmlFor="fe-choices">{t('options')}</Label>
              <Textarea id="fe-choices" value={draft.choicesText} onChange={(e) => set('choicesText', e.target.value)} rows={4} placeholder={'1BHK\n2BHK\n3BHK\nVilla'} />
              {choices.length === 0 && <p className="text-xs text-muted-foreground">{t('needOption')}</p>}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="fe-help">{t('help')}</Label>
            <Input id="fe-help" value={draft.help_text} onChange={(e) => set('help_text', e.target.value)} maxLength={200} placeholder={t('helpPlaceholder')} />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fe-section">{t('sectionLabel')}</Label>
              <Input id="fe-section" value={draft.section} onChange={(e) => set('section', e.target.value)} maxLength={40} list="fe-sections" placeholder={t('sectionPlaceholder')} />
              <datalist id="fe-sections">
                {sections.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fe-visible">{t('visible')}</Label>
              <select
                id="fe-visible"
                value={draft.visible_to}
                onChange={(e) => set('visible_to', e.target.value as FieldRole)}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
              >
                {(Object.keys(ROLE_LABELS) as FieldRole[]).map((r) => (
                  <option key={r} value={r}>
                    {tf(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fe-default">{t('default')}</Label>
            <FieldInput id="fe-default" field={previewField} value={draft.default_value} onChange={(v) => set('default_value', v)} invalid={Boolean(defaultCheck.error)} />
            {defaultCheck.error ? (
              <p className="text-xs text-red-600 dark:text-red-400">{defaultCheck.error}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{t('defaultHint', { entity })}</p>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3">
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input type="checkbox" checked={draft.is_required} onChange={(e) => set('is_required', e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                {t('required')}
                <span className="block text-xs text-muted-foreground">{t('requiredHint', { entity })}</span>
              </span>
            </label>
            {entity === 'contact' && (
              <>
                <label className="flex items-start gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={draft.show_in_list} onChange={(e) => set('show_in_list', e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                  <span>{t('showColumn')}</span>
                </label>
                <label className="flex items-start gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={draft.show_in_inbox} onChange={(e) => set('show_in_inbox', e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                  <span>{t('showInbox')}</span>
                </label>
              </>
            )}
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" className="border-border" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" form="field-editor" disabled={!canSave || saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {isNew ? t('addField') : t('saveField')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
