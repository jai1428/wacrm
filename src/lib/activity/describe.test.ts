import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ACTIVITY_AREAS, activityAreaOptions, activityCsv, describeActivity, type ActivityRow } from './describe';

function row(extra: Partial<ActivityRow>): ActivityRow {
  return {
    id: 'r1',
    actor_user_id: 'u1',
    action: 'created',
    entity_type: 'field',
    entity_id: null,
    entity_label: 'Budget',
    details: {},
    created_at: '2026-12-23T10:00:00Z',
    ...extra,
  };
}

describe('describeActivity', () => {
  it('describes privacy actions (#38)', () => {
    expect(describeActivity(row({ action: 'exported', entity_type: 'workspace', entity_label: 'Acme' }), 'Jai')).toBe('Jai downloaded a copy of the workspace data');
    expect(describeActivity(row({ action: 'erased', entity_type: 'contact', entity_label: null }), 'Asha')).toBe('Asha erased a contact and all their data');
    expect(
      describeActivity(
        row({ action: 'updated', entity_type: 'security', entity_label: null, details: { changed: ['require_two_step'], changes: { require_two_step: { from: false, to: true } } } }),
        'Jai',
      ),
    ).toBe('Jai changed privacy & security settings: 2-step required for everyone no → yes');
  });

  it('describes adds, deletes and system changes', () => {
    expect(describeActivity(row({}), 'Jai')).toBe('Jai added field "Budget"');
    expect(describeActivity(row({ action: 'deleted', entity_type: 'tag', entity_label: 'VIP' }), 'Asha')).toBe('Asha deleted tag "VIP"');
    expect(describeActivity(row({ entity_type: 'template', entity_label: 'welcome' }), null)).toBe('Metawox added template "welcome"');
  });

  it('describes updates in plain words', () => {
    expect(
      describeActivity(
        row({ action: 'updated', entity_type: 'automation', entity_label: 'Welcome', details: { changed: ['is_active'], changes: { is_active: { from: false, to: true } } } }),
        'Jai',
      ),
    ).toBe('Jai changed automation "Welcome": turned it on');
    expect(
      describeActivity(
        row({ action: 'updated', details: { changed: ['field_name', 'is_required'], changes: { field_name: { from: 'Budget', to: 'Max budget' }, is_required: { from: false, to: true } } } }),
        'Jai',
      ),
    ).toBe('Jai changed field "Budget": renamed from "Budget" to "Max budget"; required no → yes');
    expect(
      describeActivity(row({ action: 'updated', entity_type: 'whatsapp', entity_label: null, details: { changed: ['access_token'] } }), 'Jai'),
    ).toBe('Jai changed WhatsApp connection: updated access token');
  });

  it('describes team changes', () => {
    expect(describeActivity(row({ action: 'member_joined', entity_type: 'member', entity_label: 'Asha', details: { role: 'agent' } }), null)).toBe(
      'Asha joined the workspace as agent',
    );
    expect(
      describeActivity(
        row({ action: 'role_changed', entity_type: 'member', entity_label: 'Asha', details: { changes: { account_role: { from: 'agent', to: 'admin' } } } }),
        'Jai',
      ),
    ).toBe("Jai changed Asha's role from agent to admin");
    expect(describeActivity(row({ entity_type: 'invitation', entity_label: 'asha@example.com' }), 'Jai')).toBe(
      'Jai invited "asha@example.com" to the workspace',
    );
  });
});

describe('areas and export', () => {
  it('has an area for every kind of record the database logs', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '086_activity_log.sql'), 'utf8');
    const logged = [...sql.matchAll(/^\s*\('[a-z_]+',\s*'([a-z_]+)'/gm)].map((m) => m[1]);
    expect(logged.length).toBeGreaterThan(15);
    for (const t of [...logged, 'member']) expect(ACTIVITY_AREAS[t], t).toBeDefined();
    expect(activityAreaOptions().find((o) => o.label === 'Teams & routing')?.types.sort()).toEqual(['routing', 'team']);
  });

  it('exports CSV with quoting', () => {
    const csv = activityCsv([row({ entity_label: 'Budget, max' })], () => 'Jai');
    expect(csv.split('\r\n')).toEqual([
      'Time,Person,Area,Item,What happened',
      '2026-12-23T10:00:00.000Z,Jai,Custom fields,"Budget, max","Jai added field ""Budget, max"""',
    ]);
  });
});
