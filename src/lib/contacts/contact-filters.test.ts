import { describe, expect, it } from 'vitest';

import type { FieldType } from '@/lib/custom-fields/field-types';

import { applyContactFilters, describeFilters, filterRpcParams, hasFilters, needsFilterRpc, normalizeFilters, opsForType } from './contact-filters';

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

describe('field filters', () => {
  it('keeps valid field conditions and drops broken ones', () => {
    expect(
      normalizeFilters({
        fields: [
          { field: ID, op: 'gte', value: '5000000' },
          { field: ID2, op: 'empty', value: 'ignored' },
          { field: ID, op: 'gte' },
          { field: 'nope', op: 'is', value: 'x' },
          { field: ID, op: 'explode', value: 'x' },
        ],
      }),
    ).toEqual({ fields: [{ field: ID, op: 'gte', value: '5000000' }, { field: ID2, op: 'empty' }] });
  });

  it('sends field conditions to the database and needs it for them', () => {
    const f = { fields: [{ field: ID, op: 'is' as const, value: '2 BHK' }] };
    expect(filterRpcParams(f).p_field_filters).toEqual(f.fields);
    expect(filterRpcParams({}).p_field_filters).toBeNull();
    expect(needsFilterRpc(f)).toBe(true);
    expect(needsFilterRpc({ touched: 'touched' })).toBe(false);
  });

  it('describes field conditions in words', () => {
    const fields = new Map<string, { field_name: string; field_type: FieldType }>([
      [ID, { field_name: 'Budget', field_type: 'currency' }],
      [ID2, { field_name: 'Site visit', field_type: 'datetime' }],
    ]);
    expect(
      describeFilters({ fields: [{ field: ID, op: 'gte', value: '5000000' }, { field: ID2, op: 'empty' }] }, { fields }),
    ).toEqual(['Budget is at least ₹50,00,000', 'Site visit is empty']);
    expect(opsForType('multiselect').map((o) => o.op)).toEqual(['has', 'not_empty', 'empty']);
  });
});

describe('channel filter', () => {
  it('keeps known channels, drops others, and passes them to the RPC', async () => {
    const { normalizeFilters, filterRpcParams, describeFilters } = await import('./contact-filters')
    expect(normalizeFilters({ channel: 'messenger' })).toEqual({ channel: 'messenger' })
    expect(normalizeFilters({ channel: 'sms' })).toEqual({})
    expect(filterRpcParams({ channel: 'instagram' }).p_channel).toBe('instagram')
    expect(filterRpcParams({}).p_channel).toBeNull()
    expect(describeFilters({ channel: 'whatsapp' })).toEqual(['Channel: WhatsApp'])
  })

  it('filters by lead owner', () => {
    const id = '00000000-0000-0000-0000-00000000000b'
    expect(normalizeFilters({ owner: id })).toEqual({ owner: id })
    expect(normalizeFilters({ owner: 'none' })).toEqual({ owner: 'none' })
    expect(normalizeFilters({ owner: 'me' })).toEqual({})
    expect(filterRpcParams({ owner: id }).p_owner).toBe(id)
    expect(filterRpcParams({}).p_owner).toBeNull()
    expect(describeFilters({ owner: 'none' })).toEqual(['No lead owner'])
    expect(describeFilters({ owner: id }, { members: new Map([[id, 'Richa']]) })).toEqual(['Lead owner: Richa'])
  })
})
