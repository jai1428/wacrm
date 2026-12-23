'use client';

import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { groupBySection, type FieldDef } from '@/lib/custom-fields/field-types';
import { FieldInput } from './field-input';

interface Props {
  fields: FieldDef[];
  values: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  errors?: Record<string, string>;
  compact?: boolean;
  disabled?: boolean;
  idPrefix?: string;
}

/** A record's custom fields, grouped by section, with required marks, help and errors. */
export function CustomFieldsForm({ fields, values, onChange, errors = {}, compact, disabled, idPrefix = 'cf' }: Props) {
  const groups = groupBySection(fields);
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.section ?? '_'} className="space-y-3">
          {g.section && <p className="text-xs font-semibold text-foreground">{g.section}</p>}
          {g.fields.map((f) => {
            const id = `${idPrefix}-${f.id}`;
            const err = errors[f.id];
            return (
              <div key={f.id} className="space-y-1.5">
                <Label htmlFor={id} className={cn('text-muted-foreground', compact && 'text-xs')}>
                  {f.field_name}
                  {f.is_required && (
                    <span className="text-red-500" aria-label="required">
                      {' '}
                      *
                    </span>
                  )}
                </Label>
                <FieldInput
                  id={id}
                  field={f}
                  value={values[f.id] ?? ''}
                  onChange={(v) => onChange(f.id, v)}
                  invalid={Boolean(err)}
                  compact={compact}
                  disabled={disabled}
                />
                {err ? (
                  <p className="text-xs text-red-600 dark:text-red-400">{err}</p>
                ) : f.help_text ? (
                  <p className="text-xs text-muted-foreground">{f.help_text}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
