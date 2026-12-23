import { leadSourceLabel } from './leads';

/** One row of lead_source_report(): leads grouped by source, link and ad. */
export interface SourceReportRow {
  source: string;
  link_id: string | null;
  link_label: string | null;
  ad_headline: string | null;
  leads: number | string;
  converted: number | string;
}

export interface SourceTotal {
  key: string;
  label: string;
  leads: number;
  converted: number;
}

export interface SourceSummary {
  total: number;
  converted: number;
  bySource: SourceTotal[];
  topLinks: SourceTotal[];
  topAds: SourceTotal[];
}

function add(map: Map<string, SourceTotal>, key: string, label: string, leads: number, converted: number) {
  const cur = map.get(key) ?? { key, label, leads: 0, converted: 0 };
  cur.leads += leads;
  cur.converted += converted;
  map.set(key, cur);
}

const byLeads = (a: SourceTotal, b: SourceTotal) => b.leads - a.leads || a.label.localeCompare(b.label);

/** Totals per source, plus the links and ads that brought the most leads. */
export function summarizeSources(rows: SourceReportRow[], top = 5): SourceSummary {
  const sources = new Map<string, SourceTotal>();
  const links = new Map<string, SourceTotal>();
  const ads = new Map<string, SourceTotal>();
  let total = 0;
  let converted = 0;
  for (const r of rows) {
    const leads = Number(r.leads) || 0;
    const conv = Number(r.converted) || 0;
    total += leads;
    converted += conv;
    add(sources, r.source, leadSourceLabel(r.source === 'unknown' ? null : r.source), leads, conv);
    if (r.link_id) add(links, r.link_id, r.link_label ?? 'Deleted link', leads, conv);
    if (r.ad_headline) add(ads, r.ad_headline, r.ad_headline, leads, conv);
  }
  return {
    total,
    converted,
    bySource: [...sources.values()].sort(byLeads),
    topLinks: [...links.values()].sort(byLeads).slice(0, top),
    topAds: [...ads.values()].sort(byLeads).slice(0, top),
  };
}
