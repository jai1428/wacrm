import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DISPOSITION_COLORS } from './pack-colors';
import { FIELD_TYPES } from './field-types';
import { INDUSTRIES, type IndustryPack } from './industry-packs';

const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '083_industry_packs.sql'), 'utf8');
const json = sql.slice(sql.indexOf('$json$') + 6, sql.indexOf('$json$', sql.indexOf('$json$') + 6));
const catalog = JSON.parse(json) as Record<string, IndustryPack>;
const types = new Set(FIELD_TYPES.map((t) => t.type));

describe('industry packs', () => {
  it('offers exactly the industries the database knows', () => {
    expect(Object.keys(catalog).sort()).toEqual(INDUSTRIES.map((i) => i.key).sort());
    for (const i of INDUSTRIES) expect(catalog[i.key].label).toBe(i.label);
  });

  it.each(Object.entries(catalog))('%s pack is valid', (_key, pack) => {
    for (const list of [pack.lead_fields, pack.deal_fields, pack.company_fields]) {
      const names = list.map((f) => f.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      for (const f of list) {
        expect(types.has(f.type as never)).toBe(true);
        expect(f.name.length).toBeLessThanOrEqual(60);
        if (f.type === 'select' || f.type === 'multiselect') expect(f.choices?.length).toBeGreaterThan(0);
        if (f.section) expect(f.section.length).toBeLessThanOrEqual(40);
      }
    }
    for (const d of pack.dispositions) {
      expect(DISPOSITION_COLORS).toContain(d.color);
      expect(d.label.length).toBeLessThanOrEqual(40);
    }
    if (pack.pipeline) expect(pack.pipeline.stages.length).toBeGreaterThan(1);
  });
});
