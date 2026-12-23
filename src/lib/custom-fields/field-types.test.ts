import { describe, expect, it } from 'vitest';

import {
  checkAll,
  checkFieldValue,
  choicesOf,
  defaultValues,
  formatFieldValue,
  groupBySection,
  parseMulti,
  serializeMulti,
  toFieldDef,
  type FieldDef,
  type FieldType,
} from './field-types';

function field(type: FieldType, extra: Partial<FieldDef> = {}): FieldDef {
  return toFieldDef({
    id: extra.id ?? type,
    user_id: 'u',
    account_id: 'a',
    field_name: extra.field_name ?? type,
    field_type: type,
    created_at: '',
    ...extra,
  });
}

describe('checkFieldValue', () => {
  it('cleans numbers and amounts', () => {
    expect(checkFieldValue(field('number'), '1,200')).toEqual({ value: '1200' });
    expect(checkFieldValue(field('number'), 'abc').error).toBe('Enter a number');
    expect(checkFieldValue(field('currency'), '₹ 45,00,000')).toEqual({ value: '4500000' });
    expect(checkFieldValue(field('currency'), '-5').error).toBe('Enter an amount');
  });

  it('checks dates, choices and yes/no', () => {
    expect(checkFieldValue(field('date'), '2026-12-31')).toEqual({ value: '2026-12-31' });
    expect(checkFieldValue(field('date'), '31/12/2026').error).toBe('Pick a date');
    const bhk = field('select', { field_options: { choices: ['1BHK', '2BHK'] } });
    expect(checkFieldValue(bhk, '2BHK')).toEqual({ value: '2BHK' });
    expect(checkFieldValue(bhk, 'Villa').error).toBe('Pick one of the options');
    expect(checkFieldValue(field('boolean'), 'Yes')).toEqual({ value: 'yes' });
    expect(checkFieldValue(field('boolean'), 'maybe').error).toBe('Choose Yes or No');
  });

  it('checks multi-select, email, phone and links', () => {
    const loc = field('multiselect', { field_options: { choices: ['Whitefield', 'HSR', 'Indiranagar'] } });
    expect(checkFieldValue(loc, '["HSR","Whitefield","HSR"]')).toEqual({ value: '["HSR","Whitefield"]' });
    expect(checkFieldValue(loc, '["Goa"]').error).toBe('Pick from the options');
    expect(checkFieldValue(field('email'), 'Ravi@Example.com')).toEqual({ value: 'ravi@example.com' });
    expect(checkFieldValue(field('email'), 'ravi@').error).toBe('Enter a valid email');
    expect(checkFieldValue(field('phone'), '+91 98765-43210')).toEqual({ value: '+919876543210' });
    expect(checkFieldValue(field('url'), 'metawox.com/pricing')).toEqual({ value: 'https://metawox.com/pricing' });
    expect(checkFieldValue(field('url'), 'nope').error).toBe('Enter a valid link');
  });

  it('treats blanks as clearing the value', () => {
    expect(checkFieldValue(field('number'), '   ')).toEqual({ value: '' });
  });
});

describe('formatFieldValue', () => {
  it('formats for reading', () => {
    expect(formatFieldValue(field('currency'), '4500000')).toBe('₹45,00,000');
    expect(formatFieldValue(field('boolean'), 'yes')).toBe('Yes');
    expect(formatFieldValue(field('multiselect'), '["HSR","Whitefield"]')).toBe('HSR, Whitefield');
    expect(formatFieldValue(field('date'), '2026-12-31')).toBe('31 Dec 2026');
    expect(formatFieldValue(field('text'), '')).toBe('');
  });
});

describe('multi-select storage', () => {
  it('reads old plain text as one item and writes a JSON list', () => {
    expect(parseMulti('HSR')).toEqual(['HSR']);
    expect(parseMulti('["a","b"]')).toEqual(['a', 'b']);
    expect(serializeMulti([' a ', 'a', ''])).toBe('["a"]');
    expect(serializeMulti([])).toBe('');
  });
});

describe('checkAll', () => {
  it('reports required fields and bad values', () => {
    const budget = field('currency', { id: 'b', is_required: true });
    const visit = field('date', { id: 'v' });
    const res = checkAll([budget, visit], { b: '', v: 'soon' });
    expect(res.errors).toEqual({ b: 'Required', v: 'Pick a date' });
  });
});

describe('helpers', () => {
  it('reads choices, defaults and sections', () => {
    expect(choicesOf({ field_options: { choices: [' A ', '', 3, 'B'] } })).toEqual(['A', 'B']);
    const a = field('text', { id: 'a', position: 2, section: 'Requirement', default_value: 'x' });
    const b = field('text', { id: 'b', position: 1 });
    const c = field('text', { id: 'c', position: 3, section: 'Requirement' });
    expect(defaultValues([a, b])).toEqual({ a: 'x' });
    expect(groupBySection([a, b, c]).map((g) => [g.section, g.fields.map((f) => f.id)])).toEqual([
      [null, ['b']],
      ['Requirement', ['a', 'c']],
    ]);
  });
});
