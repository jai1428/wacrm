import { describe, expect, it } from 'vitest';

import { applyContactFilters, describeFilters, filterRpcParams, hasFilters, normalizeFilters } from './contact-filters';

const ID = '11111111-2222-4333-8444-555555555555';
const ID2 = '66666666-7777-4888-9999-aaaaaaaaaaaa';

/** Records each filter call so tests can check what was applied. */
function recorder() {
  const calls: string[] = [];
  const q = {
    or: (v: string) => (calls.push(`or ${v}`), q),
    like: (c: string, v: string) => (calls.push(`like ${c} ${v}`), q),
    eq: (c: string, v: unknown) => (calls.push(`eq ${c} ${v}`), q),
    is: (c: string) => (calls.push(`is ${c} null`), q),
    not: (c: string, op: string) => (calls.push(`not ${c} ${op} null`), q),
    lt: (c: string, v: string) => (calls.push(`lt ${c} ${v}`), q),
    gte: (c: string, v: string) => (calls.push(`gte ${c} ${v}`), q),
  };
  return { q, calls };
}

describe('normalizeFilters', () => {
  it('keeps valid filters and drops malformed ones', () => {
    expect(
      normalizeFilters({
        search: '  Ravi ',
        tagIds: [ID, 'nope', 4],
        countryCode: '91',
        dispositionId: 'not-a-uuid',
        touched: 'untouched',
        followUp: 'sometime',
        leadSource: 'whatsapp_ad',
        companyId: ID2,
        extra: 'ignored',
      }),
    ).toEqual({ search: 'Ravi', tagIds: [ID], countryCode: '91', touched: 'untouched', leadSource: 'whatsapp_ad', companyId: ID2 });
  });

  it('treats junk as no filters', () => {
    expect(normalizeFilters(null)).toEqual({});
    expect(normalizeFilters('x')).toEqual({});
    expect(hasFilters({ search: '   ' })).toBe(false);
    expect(hasFilters({ touched: 'touched' })).toBe(true);
  });
});

describe('applyContactFilters', () => {
  it('applies each filter to the query', () => {
    const { q, calls } = recorder();
    const now = new Date(2026, 11, 23, 15, 0, 0);
    applyContactFilters(q, { dispositionId: ID, touched: 'untouched', followUp: 'today', leadSource: 'link', companyId: ID2 }, now);
    const tomorrow = new Date(2026, 11, 24).toISOString();
    expect(calls).toEqual([
      `eq disposition_id ${ID}`,
      'is first_touched_at null',
      `gte next_follow_up_at ${now.toISOString()}`,
      `lt next_follow_up_at ${tomorrow}`,
      'eq lead_source link',
      `eq company_id ${ID2}`,
    ]);
  });

  it('adds nothing without filters', () => {
    const { q, calls } = recorder();
    applyContactFilters(q, {});
    expect(calls).toEqual([]);
  });
});

describe('filterRpcParams', () => {
  it('maps filters to the RPC arguments', () => {
    const p = filterRpcParams({ tagIds: [ID], leadSource: 'whatsapp', followUp: 'overdue' });
    expect(p.p_tag_ids).toEqual([ID]);
    expect(p.p_lead_source).toBe('whatsapp');
    expect(p.p_follow_up).toBe('overdue');
    expect(p.p_company_id).toBeNull();
    expect(p.p_disposition_id).toBeNull();
  });
});

describe('describeFilters', () => {
  it('describes filters with names', () => {
    expect(
      describeFilters(
        { tagIds: [ID], dispositionId: ID2, touched: 'touched', leadSource: 'whatsapp_ad', followUp: 'none' },
        { tags: new Map([[ID, 'VIP']]), dispositions: new Map([[ID2, 'Interested']]) },
      ),
    ).toEqual(['Tag: VIP', 'Interested', 'Touched', 'No follow-up', 'Source: Click-to-WhatsApp ad']);
  });
});
