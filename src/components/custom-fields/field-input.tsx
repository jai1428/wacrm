'use client';

import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { choicesOf, parseMulti, serializeMulti, type FieldDef } from '@/lib/custom-fields/field-types';

interface Props {
  field: FieldDef;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  invalid?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

/** datetime values are stored as ISO; the input wants local "YYYY-MM-DDTHH:mm". */
function toLocalDateTime(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The right input for each field type. */
export function FieldInput({ field, value, onChange, id, invalid, compact, disabled }: Props) {
  const t = useTranslations('FieldInput');
  const base = cn(
    'bg-muted border-border text-foreground placeholder:text-muted-foreground',
    compact ? 'h-8 text-sm' : '',
    invalid && 'border-red-500 focus-visible:ring-red-500/30',
  );
  const selectCls = cn(
    'w-full rounded-md border border-border bg-muted px-2 text-sm text-foreground',
    compact ? 'h-8' : 'h-9',
    invalid && 'border-red-500',
  );
  const common = { id, disabled, 'aria-invalid': invalid || undefined };

  switch (field.field_type) {
    case 'textarea':
      return <Textarea {...common} value={value} onChange={(e) => onChange(e.target.value)} rows={compact ? 2 : 3} maxLength={5000} className={base} />;
    case 'number':
      return <Input {...common} type="number" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className={base} />;
    case 'currency':
      return (
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₹</span>
          <Input {...common} type="number" inputMode="decimal" min={0} step="any" value={value} onChange={(e) => onChange(e.target.value)} className={cn(base, 'pl-6')} />
        </div>
      );
    case 'date':
      return <Input {...common} type="date" value={value} onChange={(e) => onChange(e.target.value)} className={base} />;
    case 'datetime':
      return <Input {...common} type="datetime-local" value={toLocalDateTime(value)} onChange={(e) => onChange(e.target.value)} className={base} />;
    case 'email':
      return <Input {...common} type="email" value={value} onChange={(e) => onChange(e.target.value)} className={base} />;
    case 'phone':
      return <Input {...common} type="tel" value={value} onChange={(e) => onChange(e.target.value)} className={base} />;
    case 'url':
      return <Input {...common} type="url" value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://" className={base} />;
    case 'boolean':
      return (
        <select {...common} value={value} onChange={(e) => onChange(e.target.value)} className={selectCls}>
          <option value="">{t('notSet')}</option>
          <option value="yes">{t('yes')}</option>
          <option value="no">{t('no')}</option>
        </select>
      );
    case 'select': {
      const choices = choicesOf(field);
      return (
        <select {...common} value={value} onChange={(e) => onChange(e.target.value)} className={selectCls}>
          <option value="">{t('notSet')}</option>
          {value && !choices.includes(value) && <option value={value}>{value}</option>}
          {choices.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      );
    }
    case 'multiselect': {
      const choices = choicesOf(field);
      const picked = parseMulti(value);
      const all = [...choices, ...picked.filter((p) => !choices.includes(p))];
      return (
        <div {...common} role="group" className="flex flex-wrap gap-1.5">
          {all.map((c) => {
            const on = picked.includes(c);
            return (
              <button
                key={c}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() => onChange(serializeMulti(on ? picked.filter((p) => p !== c) : [...picked, c]))}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
                  on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted',
                )}
              >
                {c}
              </button>
            );
          })}
          {all.length === 0 && <span className="text-xs text-muted-foreground">{t('noOptions')}</span>}
        </div>
      );
    }
    default:
      return <Input {...common} value={value} onChange={(e) => onChange(e.target.value)} maxLength={5000} className={base} />;
  }
}
