import { describe, expect, it } from 'vitest';

import { summarizeSources } from './source-report';

describe('summarizeSources', () => {
  it('totals leads by source, link and ad', () => {
    const s = summarizeSources([
      { source: 'whatsapp', link_id: null, link_label: null, ad_headline: null, leads: '7', converted: '1' },
      { source: 'link', link_id: 'l1', link_label: 'Diwali poster', ad_headline: null, leads: 4, converted: 2 },
      { source: 'link', link_id: 'l2', link_label: 'Shop QR', ad_headline: null, leads: 5, converted: 0 },
      { source: 'whatsapp_ad', link_id: null, link_label: null, ad_headline: '2BHK offer', leads: 3, converted: 1 },
      { source: 'whatsapp_ad', link_id: null, link_label: null, ad_headline: 'Villa launch', leads: 1, converted: 0 },
      { source: 'unknown', link_id: null, link_label: null, ad_headline: null, leads: 2, converted: 0 },
    ]);
    expect(s.total).toBe(22);
    expect(s.converted).toBe(4);
    expect(s.bySource.map((x) => [x.label, x.leads, x.converted])).toEqual([
      ['Short link or QR code', 9, 2],
      ['WhatsApp message', 7, 1],
      ['Click-to-WhatsApp ad', 4, 1],
      ['Unknown', 2, 0],
    ]);
    expect(s.topLinks.map((x) => x.label)).toEqual(['Shop QR', 'Diwali poster']);
    expect(s.topAds.map((x) => [x.label, x.leads])).toEqual([
      ['2BHK offer', 3],
      ['Villa launch', 1],
    ]);
  });

  it('handles no leads', () => {
    expect(summarizeSources([])).toEqual({ total: 0, converted: 0, bySource: [], topLinks: [], topAds: [] });
  });
});
