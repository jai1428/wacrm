'use client';

import { useTranslations } from 'next-intl';

const OP_KEYS: Record<string, string> = {
  'is filled in': 'isFilledIn',
  'is empty': 'isEmpty',
  'is at least': 'isAtLeast',
  'is at most': 'isAtMost',
  equals: 'equals',
  'is on or after': 'isOnOrAfter',
  'is on or before': 'isOnOrBefore',
  is: 'is',
  'is not': 'isNot',
  includes: 'includes',
  contains: 'contains',
  'is exactly': 'isExactly',
};
import { useState } from 'react';
import { Plus, SlidersHorizontal, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { FieldInput } from '@/components/custom-fields/field-input';
import { checkFieldValue, type FieldDef } from '@/lib/custom-fields/field-types';
import { describeFieldFilter, NO_VALUE_OPS, opsForType, type FieldFilter, type FieldOp } from '@/lib/contacts/contact-filters';

interface Props {
  fields: FieldDef[];
  value: FieldFilter[];
  onChange: (next: FieldFilter[]) => void;
}

/** Filter contacts by custom lead fields, e.g. "Budget is at least ₹50,00,000". */
export function FieldFilterMenu({ fields, value, onChange }: Props) {
  const t = useTranslations('FieldFilter');
  const [open, setOpen] = useState(false);
  const [fieldId, setFieldId] = useState('');
  const [op, setOp] = useState<FieldOp | ''>('');
  const [arg, setArg] = useState('');

  if (fields.length === 0) return null;

  const field = fields.find((f) => f.id === fieldId);
  const ops = field ? opsForType(field.field_type) : [];
  const needsValue = op !== '' && !NO_VALUE_OPS.includes(op);
  // A multi-select is compared one option at a time (a dropdown), and a
  // date-and-time by its day (a date picker).
  const inputField: FieldDef | undefined = !field
    ? undefined
    : field.field_type === 'multiselect'
      ? { ...field, field_type: 'select' }
      : field.field_type === 'datetime'
        ? { ...field, field_type: 'date' }
        : field;
  const checked = inputField && needsValue ? checkFieldValue(inputField, arg) : null;
  const canAdd = Boolean(field && op && (!needsValue || (checked && checked.value && !checked.error)));

  function add() {
    if (!field || !op) return;
    const next: FieldFilter = needsValue ? { field: field.id, op, value: checked!.value } : { field: field.id, op };
    onChange([...value, next]);
    setFieldId('');
    setOp('');
    setArg('');
  }

  const byId = new Map(fields.map((f) => [f.id, f]));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" className="shrink-0 border-border text-muted-foreground hover:bg-muted" />}>
        <SlidersHorizontal className="size-4" />
        {t('fields')}
        {value.length > 0 && (
          <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
            {value.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3 p-3">
        <p className="text-sm font-medium text-popover-foreground">{t('title')}</p>
        {value.length > 0 && (
          <ul className="space-y-1">
            {value.map((ff, i) => (
              <li key={`${ff.field}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                <span className="min-w-0 truncate">{describeFieldFilter(ff, byId.get(ff.field))}</span>
                <button
                  type="button"
                  aria-label={t('remove')}
                  onClick={() => onChange(value.filter((_, k) => k !== i))}
                  className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-2 border-t border-border pt-3">
          <select
            value={fieldId}
            onChange={(e) => {
              setFieldId(e.target.value);
              const f = fields.find((x) => x.id === e.target.value);
              setOp(f ? opsForType(f.field_type)[0].op : '');
              setArg('');
            }}
            aria-label={t('field')}
            className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
          >
            <option value="">{t('choose')}</option>
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.field_name}
              </option>
            ))}
          </select>
          {field && (
            <select
              value={op}
              onChange={(e) => setOp(e.target.value as FieldOp)}
              aria-label={t('condition')}
              className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground"
            >
              {ops.map((o) => (
                <option key={o.op} value={o.op}>
                  {OP_KEYS[o.label] ? t(`ops.${OP_KEYS[o.label]}`) : o.label}
                </option>
              ))}
            </select>
          )}
          {inputField && needsValue && (
            <FieldInput
              field={inputField}
              value={arg}
              onChange={setArg}
              compact
              invalid={Boolean(arg && checked?.error)}
            />
          )}
          <Button size="sm" className="w-full" disabled={!canAdd} onClick={add}>
            <Plus className="size-3.5" />
            {t('add')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
