import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SETTINGS_SECTIONS } from '@/components/settings/settings-sections';
import { findArticle, searchArticles, HELP_ARTICLES, HELP_CATEGORIES } from '@/lib/help/articles';
import { ALL_STEPS, CHECKLIST, checklistProgress, groupProgress } from './checklist';

const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '085_setup_progress.sql'), 'utf8');

describe('setup checklist', () => {
  it('has a database flag for every step and no extra flags', () => {
    const flags = [...sql.matchAll(/^\s*'([a-z]+)', /gm)].map((m) => m[1]).sort();
    expect(flags).toEqual(ALL_STEPS.map((s) => s.id).sort());
  });

  it('links every step to a help article and a real settings section', () => {
    for (const s of ALL_STEPS) {
      expect(findArticle(s.help), s.help).toBeDefined();
      const tab = s.href.match(/[?&]tab=([a-z-]+)/)?.[1];
      if (tab) expect(SETTINGS_SECTIONS).toContain(tab);
    }
  });

  it('counts progress and picks the next step in order', () => {
    expect(checklistProgress({})).toMatchObject({ done: 0, total: 12, complete: false, next: { id: 'whatsapp' } });
    const p = checklistProgress({ whatsapp: true, contacts: true });
    expect(p.done).toBe(2);
    expect(p.next?.id).toBe('fields');
    const all = Object.fromEntries(ALL_STEPS.map((s) => [s.id, true]));
    expect(checklistProgress(all)).toMatchObject({ complete: true, next: null });
    expect(groupProgress(CHECKLIST[0], { link: true })).toEqual({ done: 1, total: 4 });
  });
});

describe('help articles', () => {
  it('have unique slugs, known categories and settings links that exist', () => {
    const slugs = HELP_ARTICLES.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const a of HELP_ARTICLES) {
      expect(HELP_CATEGORIES).toContain(a.category);
      for (const l of a.links ?? []) {
        const tab = l.href.match(/[?&]tab=([a-z-]+)/)?.[1];
        if (tab) expect(SETTINGS_SECTIONS).toContain(tab);
      }
    }
  });

  it('search finds articles by every word', () => {
    expect(searchArticles('').length).toBe(HELP_ARTICLES.length);
    expect(searchArticles('reopen 24 hours').map((a) => a.slug)).toContain('reopen-chat');
    expect(searchArticles('qr poster').map((a) => a.slug)).toContain('links-and-qr');
    expect(searchArticles('zzzz-nothing')).toEqual([]);
  });
});

describe('rankArticles', () => {
  it('finds the right guide for everyday questions', async () => {
    const { rankArticles } = await import('@/lib/help/articles');
    expect(rankArticles('How do I message a customer after 24 hours?')[0]?.slug).toBe('reopen-chat');
    expect(rankArticles('how to import contacts from excel')[0]?.slug).toBe('import-contacts');
    expect(rankArticles('add budget field for leads')[0]?.slug).toBe('custom-fields');
    expect(rankArticles('the of and')).toEqual([]);
  });
});
