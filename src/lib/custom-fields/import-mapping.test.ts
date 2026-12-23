import { describe, expect, it } from 'vitest';

import { toFieldDef, type FieldDef, type FieldType } from './field-types';
import { autoMapColumns, mappableColumns, rowFieldValues } from './import-mapping';

function field(id: string, name: string, type: FieldType, extra: Partial<FieldDef> = {}): FieldDef {
  return toFieldDef({ id, user_id: 'u', account_id: 'a', field_name: name, field_type: type, created_at: '', ...extra });
}

const budget = field('b', 'Budget', 'currency');
const type = field('t', 'Property type', 'select', { field_options: { choices: ['1 BHK', '2 BHK'] } });
const visit = field('v', 'Site visit date', 'date');
const locs = field('l', 'Locations', 'multiselect', { field_options: { choices: ['HSR', 'Whitefield'] } });
const byId = new Map([budget, type, visit, locs].map((f) => [f.id, f]));

describe('mappableColumns', () => {
  it('leaves out columns the importer already uses', () => {
    expect(mappableColumns(['email', 'company', 'budget'])).toEqual(['budget']);
    expect(mappableColumns(undefined)).toEqual([]);
  });
});

describe('autoMapColumns', () => {
  it('matches columns to fields by name, ignoring case and spacing', () => {
    expect(autoMapColumns(['budget', 'property_type', 'city'], [budget, type, visit])).toEqual({
      budget: 'b',
      property_type: 't',
      city: '',
    });
  });
});

describe('rowFieldValues', () => {
  it('cleans values and skips ones that do not fit', () => {
    const map = { budget: 'b', 'property type': 't', visit: 'v', city: '', locations: 'l' };
    const res = rowFieldValues(
      { budget: '₹45,00,000', 'property type': '3 BHK', visit: '2026-12-31', city: 'Pune', locations: 'HSR; Whitefield' },
      map,
      byId,
    );
    expect(res.values).toEqual({ b: '4500000', v: '2026-12-31', l: '["HSR","Whitefield"]' });
    expect(res.invalid).toBe(1);
  });

  it('ignores empty cells', () => {
    expect(rowFieldValues({ budget: '  ' }, { budget: 'b' }, byId)).toEqual({ values: {}, invalid: 0 });
  });
});
