import type { CustomField } from '@/types';

export type FieldEntity = 'contact' | 'deal' | 'company';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'datetime'
  | 'select'
  | 'multiselect'
  | 'boolean'
  | 'email'
  | 'phone'
  | 'url';

export type FieldRole = 'viewer' | 'agent' | 'admin';

export const ENTITY_LABELS: Record<FieldEntity, { one: string; many: string }> = {
  contact: { one: 'Lead', many: 'Leads' },
  deal: { one: 'Deal', many: 'Deals' },
  company: { one: 'Company', many: 'Companies' },
};

export const FIELD_TYPES: { type: FieldType; label: string; hint: string }[] = [
  { type: 'text', label: 'Short text', hint: 'A name, city or reference number' },
  { type: 'textarea', label: 'Long text', hint: 'Requirements or remarks' },
  { type: 'number', label: 'Number', hint: 'Age, family size, quantity' },
  { type: 'currency', label: 'Amount (₹)', hint: 'Budget, loan amount, fees' },
  { type: 'date', label: 'Date', hint: 'Site visit, renewal or birthday' },
  { type: 'datetime', label: 'Date and time', hint: 'Appointment or demo slot' },
  { type: 'select', label: 'Dropdown', hint: 'Pick one: 1BHK, 2BHK, 3BHK' },
  { type: 'multiselect', label: 'Multi-select', hint: 'Pick several: preferred locations' },
  { type: 'boolean', label: 'Yes / No', hint: 'Documents received? Pre-approved?' },
  { type: 'email', label: 'Email', hint: 'A second email address' },
  { type: 'phone', label: 'Phone', hint: 'Alternate or office number' },
  { type: 'url', label: 'Link', hint: 'Website, listing or document link' },
];

export const ROLE_LABELS: Record<FieldRole, string> = {
  viewer: 'Everyone',
  agent: 'Agents and above',
  admin: 'Admins and owner only',
};

export function fieldTypeLabel(type: string): string {
  return FIELD_TYPES.find((t) => t.type === type)?.label ?? 'Short text';
}

/** A field as the app uses it, with the v2 settings filled in. */
export interface FieldDef extends CustomField {
  entity: FieldEntity;
  field_type: FieldType;
  help_text: string | null;
  default_value: string | null;
  is_required: boolean;
  section: string | null;
  position: number;
  visible_to: FieldRole;
  show_in_list: boolean;
  show_in_inbox: boolean;
}

export const HAS_CHOICES: FieldType[] = ['select', 'multiselect'];

/** The options of a dropdown or multi-select field. */
export function choicesOf(field: Pick<CustomField, 'field_options'>): string[] {
  const raw = (field.field_options as { choices?: unknown } | undefined)?.choices;
  if (!Array.isArray(raw)) return [];
  return raw.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim());
}

/** Multi-select values are stored as a JSON list; older plain text counts as one item. */
export function parseMulti(value: string | null | undefined): string[] {
  const v = (value ?? '').trim();
  if (!v) return [];
  if (v.startsWith('[')) {
    try {
      const arr = JSON.parse(v);
      if (Array.isArray(arr)) return arr.filter((x): x is string => typeof x === 'string' && x !== '');
    } catch {
      /* fall through */
    }
  }
  return [v];
}

export function serializeMulti(items: string[]): string {
  const clean = [...new Set(items.map((i) => i.trim()).filter(Boolean))];
  return clean.length ? JSON.stringify(clean) : '';
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface FieldCheck {
  /** The value to store; '' means clear it. */
  value: string;
  error?: string;
}

/** Cleans up a value typed into a field and says what's wrong with it, if anything. */
export function checkFieldValue(field: Pick<FieldDef, 'field_type' | 'field_options' | 'field_name'>, raw: string | null | undefined): FieldCheck {
  const v = (raw ?? '').trim();
  if (!v) return { value: '' };
  switch (field.field_type) {
    case 'number': {
      const n = Number(v.replace(/,/g, ''));
      return Number.isFinite(n) ? { value: String(n) } : { value: v, error: 'Enter a number' };
    }
    case 'currency': {
      const n = Number(v.replace(/[₹,\s]/g, ''));
      return Number.isFinite(n) && n >= 0 ? { value: String(Math.round(n * 100) / 100) } : { value: v, error: 'Enter an amount' };
    }
    case 'date':
      return DATE.test(v) && !Number.isNaN(new Date(v).getTime()) ? { value: v } : { value: v, error: 'Pick a date' };
    case 'datetime': {
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? { value: v, error: 'Pick a date and time' } : { value: d.toISOString() };
    }
    case 'select': {
      const choices = choicesOf(field);
      return choices.length === 0 || choices.includes(v) ? { value: v } : { value: v, error: 'Pick one of the options' };
    }
    case 'multiselect': {
      const choices = choicesOf(field);
      const items = parseMulti(v);
      const bad = choices.length > 0 && items.some((i) => !choices.includes(i));
      return bad ? { value: v, error: 'Pick from the options' } : { value: serializeMulti(items) };
    }
    case 'boolean':
      if (['yes', 'true', '1', 'y'].includes(v.toLowerCase())) return { value: 'yes' };
      if (['no', 'false', '0', 'n'].includes(v.toLowerCase())) return { value: 'no' };
      return { value: v, error: 'Choose Yes or No' };
    case 'email':
      return EMAIL.test(v) ? { value: v.toLowerCase() } : { value: v, error: 'Enter a valid email' };
    case 'phone': {
      const digits = v.replace(/[^\d+]/g, '');
      return digits.replace(/\D/g, '').length >= 6 ? { value: digits } : { value: v, error: 'Enter a phone number' };
    }
    case 'url': {
      const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
      try {
        const u = new URL(url);
        return u.hostname.includes('.') ? { value: u.toString() } : { value: v, error: 'Enter a valid link' };
      } catch {
        return { value: v, error: 'Enter a valid link' };
      }
    }
    default:
      return { value: v.slice(0, 5000) };
  }
}

/** A stored value as people read it: ₹ amounts, local dates, Yes/No, joined lists. */
export function formatFieldValue(field: Pick<FieldDef, 'field_type'>, value: string | null | undefined, locale = 'en-IN'): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  switch (field.field_type) {
    case 'currency': {
      const n = Number(v);
      return Number.isFinite(n) ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n) : v;
    }
    case 'number': {
      const n = Number(v);
      return Number.isFinite(n) ? new Intl.NumberFormat(locale).format(n) : v;
    }
    case 'date': {
      const d = DATE.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
      return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    }
    case 'datetime': {
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? v : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    }
    case 'multiselect':
      return parseMulti(v).join(', ');
    case 'boolean':
      return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v;
    default:
      return v;
  }
}

/** Required fields that are still empty. */
export function missingRequired(fields: Pick<FieldDef, 'id' | 'is_required'>[], values: Record<string, string>): string[] {
  return fields.filter((f) => f.is_required && !(values[f.id] ?? '').trim()).map((f) => f.id);
}

/** Checks every value; returns cleaned values and an error per field id. */
export function checkAll(fields: FieldDef[], values: Record<string, string>): { values: Record<string, string>; errors: Record<string, string> } {
  const out: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (!(f.id in values)) continue;
    const res = checkFieldValue(f, values[f.id]);
    out[f.id] = res.value;
    if (res.error) errors[f.id] = res.error;
  }
  for (const id of missingRequired(fields, out)) {
    if (!errors[id]) errors[id] = 'Required';
  }
  return { values: out, errors };
}

/** Starting values for a new record: each field's default, if it has one. */
export function defaultValues(fields: FieldDef[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) if (f.default_value) out[f.id] = f.default_value;
  return out;
}

/** Groups fields by section, keeping their order; fields without a section come first. */
export function groupBySection(fields: FieldDef[]): { section: string | null; fields: FieldDef[] }[] {
  const groups: { section: string | null; fields: FieldDef[] }[] = [];
  const sorted = [...fields].sort((a, b) => a.position - b.position || a.field_name.localeCompare(b.field_name));
  for (const f of sorted) {
    const key = f.section?.trim() || null;
    let g = groups.find((x) => x.section === key);
    if (!g) {
      g = { section: key, fields: [] };
      if (key === null) groups.unshift(g);
      else groups.push(g);
    }
    g.fields.push(f);
  }
  return groups;
}

/** Fills in v2 settings for a row read from custom_fields. */
export function toFieldDef(row: CustomField): FieldDef {
  return {
    ...row,
    entity: (row.entity as FieldEntity) ?? 'contact',
    field_type: (FIELD_TYPES.some((t) => t.type === row.field_type) ? row.field_type : 'text') as FieldType,
    help_text: row.help_text ?? null,
    default_value: row.default_value ?? null,
    is_required: Boolean(row.is_required),
    section: row.section ?? null,
    position: row.position ?? 0,
    visible_to: (row.visible_to as FieldRole) ?? 'viewer',
    show_in_list: Boolean(row.show_in_list),
    show_in_inbox: row.show_in_inbox ?? true,
  };
}
