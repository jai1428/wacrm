'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { checkAll, type FieldDef, type FieldEntity } from '@/lib/custom-fields/field-types';
import { loadCustomValues, saveCustomValues } from '@/lib/custom-fields/values';
import { CustomFieldsForm } from './custom-fields-form';
import { useFieldDefs } from './use-field-defs';

interface Props {
  entity: FieldEntity;
  recordId: string;
  /** Which fields to show, e.g. only those marked for the inbox. */
  include?: (field: FieldDef) => boolean;
  onSaved?: () => void;
}

/** A record's custom fields, editable in place, with a Save button once something changes. */
export function RecordFieldsPanel({ entity, recordId, include, onSaved }: Props) {
  const all = useFieldDefs(entity);
  const canEdit = useCan('send-messages');
  const fields = useMemo(() => (all ?? []).filter((f) => (include ? include(f) : true)), [all, include]);
  const t = useTranslations('RecordFields');
  const [saved, setSaved] = useState<Record<string, string> | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCustomValues(createClient(), entity, recordId)
      .then((v) => {
        if (cancelled) return;
        setSaved(v);
        setValues(v);
        setErrors({});
      })
      .catch(() => {
        if (!cancelled) setSaved({});
      });
    return () => {
      cancelled = true;
    };
  }, [entity, recordId]);

  if (!all || fields.length === 0) return null;

  const dirty = saved !== null && fields.some((f) => (values[f.id] ?? '') !== (saved[f.id] ?? ''));

  async function save() {
    const toCheck: Record<string, string> = {};
    for (const f of fields) toCheck[f.id] = values[f.id] ?? '';
    const checked = checkAll(fields, toCheck);
    setErrors(checked.errors);
    if (Object.keys(checked.errors).length > 0) {
      toast.error(t('fixFields'));
      return;
    }
    setSaving(true);
    try {
      await saveCustomValues(createClient(), entity, recordId, checked.values);
      const next = { ...(saved ?? {}), ...checked.values };
      setSaved(next);
      setValues(next);
      toast.success(t('saved'));
      onSaved?.();
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      {saved === null ? (
        <Loader2 className="size-4 animate-spin text-primary" />
      ) : (
        <CustomFieldsForm
          fields={fields}
          values={values}
          errors={errors}
          compact
          disabled={!canEdit}
          idPrefix={`${entity}-${recordId.slice(0, 8)}`}
          onChange={(id, v) => {
            setValues((prev) => ({ ...prev, [id]: v }));
            setErrors((prev) => {
              if (!prev[id]) return prev;
              const next = { ...prev };
              delete next[id];
              return next;
            });
          }}
        />
      )}
      {dirty && canEdit && (
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {t('save')}
          </Button>
          <Button size="sm" variant="outline" className="border-border" onClick={() => saved && setValues(saved)}>
            {t('cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}
