import { checkFieldValue, type FieldDef } from './field-types';

/** File columns the importer already uses for built-in contact details. */
const BUILT_IN = new Set(['email', 'company']);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Extra columns a file could fill custom fields from (built-in ones left out). */
export function mappableColumns(columns: string[] | undefined): string[] {
  return (columns ?? []).filter((c) => !BUILT_IN.has(c.trim().toLowerCase()));
}

/** Matches each column to the lead field with the same name ("budget" → Budget); '' = not used. */
export function autoMapColumns(columns: string[], fields: Pick<FieldDef, 'id' | 'field_name'>[]): Record<string, string> {
  const byName = new Map(fields.map((f) => [norm(f.field_name), f.id]));
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const col of columns) {
    const id = byName.get(norm(col));
    if (id && !used.has(id)) {
      out[col] = id;
      used.add(id);
    } else {
      out[col] = '';
    }
  }
  return out;
}

/**
 * One row's custom values from its file cells. Values that don't fit the
 * field (e.g. "soon" for a date) are left out and counted.
 */
export function rowFieldValues(
  cells: Record<string, string> | undefined,
  columnMap: Record<string, string>,
  fieldsById: Map<string, FieldDef>,
): { values: Record<string, string>; invalid: number } {
  const values: Record<string, string> = {};
  let invalid = 0;
  for (const [col, fieldId] of Object.entries(columnMap)) {
    if (!fieldId) continue;
    const field = fieldsById.get(fieldId);
    const raw = cells?.[col] ?? '';
    if (!field || !raw.trim()) continue;
    // A multi-select cell may list options separated by commas or semicolons.
    const input =
      field.field_type === 'multiselect' && !raw.trim().startsWith('[')
        ? JSON.stringify(raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean))
        : raw;
    const res = checkFieldValue(field, input);
    if (res.error || !res.value) {
      invalid++;
      continue;
    }
    values[fieldId] = res.value;
  }
  return { values, invalid };
}
