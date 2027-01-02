/**
 * AI business advisor (roadmap #75). Pure functions, no I/O:
 *
 *  - advisorSignals(): findings worked out from a workspace's own reports
 *    (leads with no reply, a source that brings deals, a template that
 *    loses replies...). Each carries the numbers behind it and a link to
 *    act on it, so every tip shown is grounded in real numbers even when
 *    AI isn't available.
 *  - advisorFacts(): the same reports, trimmed to what the AI needs.
 *  - advisorPrompt() / parseAdvice(): AI picks the findings that matter
 *    most and explains them in plain words; it never makes up numbers.
 *  - askPrompt(): questions about the numbers, answered from the facts.
 */

import { formatMoney } from '@/lib/reports/digest'
import {
  changePct,
  costPer,
  daysLeft,
  leakiestStage,
  lowBalance,
  percent,
  slowestStage,
  type BusinessReport,
  type HealthReport,
  type StagesReport,
  type TeamReport,
} from '@/lib/reports/report'
import { scoreTemplates, type TemplatePerformanceData } from '@/lib/templates/performance'
import type { ChatMessage } from '@/lib/ai/types'

export const SIGNAL_KINDS = [
  'number_problem',
  'message_wallet_low',
  'ai_wallet_low',
  'messages_failing',
  'untouched_leads',
  'unassigned_leads',
  'overdue_follow_ups',
  'slow_replies',
  'low_reply_rate',
  'leads_down',
  'revenue_down',
  'costly_campaign',
  'quiet_source',
  'template_weak',
  'template_opt_outs',
  'stage_leak',
  'stage_slow',
  'automations_failing',
  'best_source',
  'best_template',
  'leads_up',
  'revenue_up',
] as const
export type SignalKind = (typeof SIGNAL_KINDS)[number]

/** high: act now; medium: worth a look; good: something working to do more of. */
export type Severity = 'high' | 'medium' | 'good'

export interface Signal {
  /** Unique within one piece of advice: the kind, plus what it's about. */
  id: string
  kind: SignalKind
  severity: Severity
  /** Numbers and names for the tip's title (ICU values). Money comes formatted. */
  values: Record<string, string | number>
  /** Where to act on it. */
  href: string
  /** How much it matters, for ordering findings of the same severity. */
  weight: number
}

export interface AdvisorInput {
  business: BusinessReport | null
  team: TeamReport | null
  health: HealthReport | null
  stages: StagesReport | null
  templates: TemplatePerformanceData | null
}

export interface Tip {
  signal: string
  /** Written by AI; empty when only the quick checks could be made. */
  title?: string
  advice?: string
}

export const MAX_TIPS = 5
/** Smallest numbers worth a finding: fewer than this is mostly luck. */
const MIN_LEADS = 10
const MIN_SOURCE_LEADS = 5

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, good: 2 }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x'
const round = (n: number, digits = 0) => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** Source keys from report_business, in words for the AI and the tips. */
export function sourceName(source: string): string {
  const s = source.replace(/_/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown'
}

// ------------------------------------------------------------
// Findings
// ------------------------------------------------------------

export function advisorSignals(input: AdvisorInput): Signal[] {
  const out: Signal[] = []
  const add = (s: Omit<Signal, 'id'> & { about?: string }) => {
    const { about, ...rest } = s
    out.push({ ...rest, id: about ? `${s.kind}:${slug(about)}` : s.kind })
  }
  const b = input.business
  const currency = b?.currency ?? input.team?.currency ?? 'INR'
  const money = (v: number) => formatMoney(v, currency)

  // --- Things that stop the business working -------------------------
  const h = input.health
  if (h) {
    if (h.number && h.number.status && h.number.status !== 'connected') {
      add({ kind: 'number_problem', severity: 'high', values: { status: h.number.status }, href: '/settings?tab=whatsapp', weight: 100 })
    } else if (h.number?.quality && ['RED', 'LOW'].includes(h.number.quality.toUpperCase())) {
      add({ kind: 'number_problem', severity: 'high', values: { status: h.number.quality.toLowerCase() }, href: '/settings?tab=whatsapp', weight: 90 })
    }
    const mw = h.wallets.message
    if (mw.used30d > 0 && (mw.balance <= 0 || lowBalance(mw.balance, mw.used30d))) {
      add({
        kind: 'message_wallet_low',
        severity: 'high',
        values: { days: mw.balance <= 0 ? 0 : (daysLeft(mw.balance, mw.used30d) ?? 0) },
        href: '/wallet',
        weight: 80,
      })
    }
    const ai = h.wallets.ai
    const aiLeft = ai.topupCredits + ai.planCredits
    if (ai.used30d > 0 && lowBalance(aiLeft, ai.used30d)) {
      add({ kind: 'ai_wallet_low', severity: 'medium', values: { days: daysLeft(aiLeft, ai.used30d) ?? 0 }, href: '/wallet', weight: 40 })
    }
    if (h.messages.failed > 0 && h.messages.outgoing > 0) {
      const share = percent(h.messages.failed, h.messages.outgoing) ?? 0
      if (h.messages.failed >= 5 || share >= 10) {
        const top = h.messages.topErrors[0]
        add({
          kind: 'messages_failing',
          severity: share >= 20 ? 'high' : 'medium',
          values: { failed: h.messages.failed, share, reason: top ? `${top.title}${top.code ? ` (${top.code})` : ''}` : '' },
          href: '/reports?tab=health',
          weight: 60 + share,
        })
      }
    }
    if (h.automations.failed >= 3) {
      const top = h.automations.top.find((a) => a.failed > 0)
      add({
        kind: 'automations_failing',
        severity: 'medium',
        values: { failed: h.automations.failed, name: top?.name ?? '' },
        href: '/automations',
        weight: 20 + h.automations.failed,
      })
    }
  }

  // --- Leads waiting ---------------------------------------------------
  const t = input.team
  if (t) {
    const untouched = t.members.reduce((s, m) => s + m.untouched, 0)
    const unassigned = t.unassigned?.untouched ?? 0
    if (untouched > 0) {
      add({ kind: 'untouched_leads', severity: untouched >= 5 ? 'high' : 'medium', values: { count: untouched }, href: '/inbox?filter=waiting', weight: 50 + untouched })
    }
    if (unassigned > 0) {
      add({ kind: 'unassigned_leads', severity: unassigned >= 5 ? 'high' : 'medium', values: { count: unassigned }, href: '/inbox?filter=unassigned', weight: 45 + unassigned })
    }
    const overdue = t.members.reduce((s, m) => s + m.followUpsOverdue, 0) + (t.unassigned?.followUpsOverdue ?? 0)
    if (overdue > 0) {
      add({ kind: 'overdue_follow_ups', severity: overdue >= 5 ? 'high' : 'medium', values: { count: overdue }, href: '/reports?tab=team', weight: 40 + overdue })
    }
    const slow = t.members
      .filter((m) => m.medianMinutes != null && m.answered >= 3 && m.medianMinutes > t.replyTargetMinutes)
      .sort((x, y) => (y.medianMinutes ?? 0) - (x.medianMinutes ?? 0))[0]
    if (slow) {
      add({
        kind: 'slow_replies',
        severity: (slow.medianMinutes ?? 0) > t.replyTargetMinutes * 3 ? 'high' : 'medium',
        values: { name: slow.name ?? 'Unnamed', minutes: round(slow.medianMinutes ?? 0), target: t.replyTargetMinutes },
        href: '/reports?tab=team',
        weight: 30 + Math.min(40, (slow.medianMinutes ?? 0) / Math.max(1, t.replyTargetMinutes)),
        about: slow.userId,
      })
    }
  }

  // --- Leads, replies and money -----------------------------------------
  if (b) {
    const c = b.current
    const p = b.previous
    const replyRate = percent(c.replied, c.leads)
    if (c.leads >= MIN_LEADS && replyRate != null && replyRate < 70) {
      add({ kind: 'low_reply_rate', severity: replyRate < 50 ? 'high' : 'medium', values: { rate: replyRate, leads: c.leads, missed: c.leads - c.replied }, href: '/inbox?filter=waiting', weight: 40 + (100 - replyRate) / 2 })
    }
    const leadChange = changePct(c.leads, p.leads)
    if (p.leads >= MIN_LEADS && leadChange != null) {
      if (leadChange <= -25) add({ kind: 'leads_down', severity: 'medium', values: { now: c.leads, before: p.leads, change: Math.abs(leadChange) }, href: '/reports?tab=compare', weight: 30 + Math.abs(leadChange) / 2 })
      else if (leadChange >= 25) add({ kind: 'leads_up', severity: 'good', values: { now: c.leads, before: p.leads, change: leadChange }, href: '/reports?tab=compare', weight: 10 + leadChange / 4 })
    }
    const revChange = changePct(c.revenue, p.revenue)
    if (p.dealsWon >= 3 && revChange != null) {
      if (revChange <= -25) add({ kind: 'revenue_down', severity: 'medium', values: { now: money(c.revenue), before: money(p.revenue), change: Math.abs(revChange) }, href: '/reports?tab=compare', weight: 35 + Math.abs(revChange) / 2 })
      else if (revChange >= 25) add({ kind: 'revenue_up', severity: 'good', values: { now: money(c.revenue), before: money(p.revenue), change: revChange }, href: '/reports?tab=compare', weight: 12 + revChange / 4 })
    }

    // Sources: the one that turns leads into deals best, and a busy one that brings none.
    const sources = b.bySource.filter((s) => s.leads >= MIN_SOURCE_LEADS)
    const best = [...sources]
      .filter((s) => s.wonLeads > 0)
      .sort((x, y) => y.wonLeads / y.leads - x.wonLeads / x.leads || y.revenue - x.revenue)[0]
    if (best && sources.length >= 2) {
      add({
        kind: 'best_source',
        severity: 'good',
        values: { source: sourceName(best.source), rate: percent(best.wonLeads, best.leads) ?? 0, leads: best.leads, revenue: money(best.revenue) },
        href: '/reports',
        weight: 15 + (percent(best.wonLeads, best.leads) ?? 0) / 5,
        about: best.source,
      })
    }
    const quiet = [...b.bySource]
      .filter((s) => s.leads >= MIN_LEADS && s.wonLeads === 0 && s.source !== best?.source)
      .sort((x, y) => y.leads - x.leads)[0]
    if (quiet && c.wonLeads > 0) {
      add({
        kind: 'quiet_source',
        severity: 'medium',
        values: { source: sourceName(quiet.source), leads: quiet.leads, replied: percent(quiet.replied, quiet.leads) ?? 0 },
        href: '/reports',
        weight: 20 + quiet.leads / 5,
        about: quiet.source,
      })
    }

    // Campaigns that cost much more per lead than the rest, or spend with no leads.
    const spending = b.byCampaign.filter((x) => x.spend > 0)
    const totalSpend = spending.reduce((s, x) => s + x.spend, 0)
    const totalLeads = spending.reduce((s, x) => s + x.leads, 0)
    const avgCpl = costPer(totalSpend, totalLeads)
    const adMoney = (v: number) => formatMoney(v, b.adCurrency ?? currency)
    const costly = spending
      .map((x) => ({ x, cpl: costPer(x.spend, x.leads) }))
      .filter(({ x, cpl }) =>
        spending.length >= 2 && totalSpend > 0 && x.spend >= totalSpend * 0.1 && (x.leads === 0 || (avgCpl != null && cpl != null && cpl >= avgCpl * 2)),
      )
      .sort((a, z) => z.x.spend - a.x.spend)[0]
    if (costly) {
      add({
        kind: 'costly_campaign',
        severity: costly.x.leads === 0 ? 'high' : 'medium',
        values: {
          name: costly.x.name || costly.x.key,
          spend: adMoney(costly.x.spend),
          leads: costly.x.leads,
          cpl: costly.cpl == null ? '–' : adMoney(costly.cpl),
          average: avgCpl == null ? '–' : adMoney(avgCpl),
        },
        href: '/ads',
        weight: 30 + (costly.x.spend / totalSpend) * 30,
        about: costly.x.key,
      })
    }
  }

  // --- Templates -----------------------------------------------------------
  if (input.templates && input.templates.templates.length) {
    const scored = scoreTemplates(input.templates.templates).filter((s) => s.score !== null)
    if (scored.length >= 2) {
      const top = scored[0]
      const bottom = scored[scored.length - 1]
      if (top.score != null && top.score >= 60) {
        add({
          kind: 'best_template',
          severity: 'good',
          values: { name: top.name, reply: round(top.rates.reply * 100), delivered: top.delivered },
          href: '/templates?tab=performance',
          weight: 12,
          about: top.key,
        })
      }
      if (bottom !== top && bottom.score != null && bottom.score < 40 && top.score != null && top.score - bottom.score >= 20) {
        add({
          kind: 'template_weak',
          severity: 'medium',
          values: { name: bottom.name, reply: round(bottom.rates.reply * 100), best: top.name, bestReply: round(top.rates.reply * 100) },
          href: '/templates?tab=performance',
          weight: 25,
          about: bottom.key,
        })
      }
    }
    const optOut = scoreTemplates(input.templates.templates)
      .filter((s) => s.delivered >= 30 && s.rates.optOut >= 0.02)
      .sort((a, z) => z.rates.optOut - a.rates.optOut)[0]
    if (optOut) {
      add({
        kind: 'template_opt_outs',
        severity: optOut.rates.optOut >= 0.05 ? 'high' : 'medium',
        values: { name: optOut.name, optOuts: optOut.optOuts, rate: round(optOut.rates.optOut * 100, 1) },
        href: '/templates?tab=performance',
        weight: 35 + optOut.rates.optOut * 200,
        about: optOut.key,
      })
    }
  }

  // --- Pipeline ----------------------------------------------------------------
  for (const p of input.stages?.pipelines ?? []) {
    const leak = leakiestStage(p)
    if (leak && leak.lost >= 3) {
      add({
        kind: 'stage_leak',
        severity: 'medium',
        values: { pipeline: p.name, stage: leak.name, lost: leak.lost },
        href: '/reports?tab=stages',
        weight: 20 + leak.lost,
        about: `${p.id}-${leak.id}`,
      })
    }
    const slow = slowestStage(p)
    if (slow && slow.medianDays != null && slow.medianDays >= 7 && slow.openNow > 0) {
      add({
        kind: 'stage_slow',
        severity: 'medium',
        values: { pipeline: p.name, stage: slow.name, days: round(slow.medianDays), open: slow.openNow, value: money(slow.openValue) },
        href: '/pipelines',
        weight: 15 + Math.min(20, slow.medianDays),
        about: `${p.id}-${slow.id}`,
      })
    }
  }

  return out.sort((a, z) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[z.severity] || z.weight - a.weight)
}

/** Tips from the findings alone, for when AI can't write them. */
export function quickTips(signals: readonly Signal[]): Tip[] {
  const problems = signals.filter((s) => s.severity !== 'good').slice(0, MAX_TIPS - 1)
  const good = signals.filter((s) => s.severity === 'good').slice(0, MAX_TIPS - problems.length)
  return [...problems, ...good].map((s) => ({ signal: s.id }))
}

// ------------------------------------------------------------
// Facts for the AI
// ------------------------------------------------------------

/** The reports trimmed to what the AI needs: numbers and names, nothing personal about customers. */
export function advisorFacts(input: AdvisorInput, meta: { workspace: string; from: string; to: string }): Record<string, unknown> {
  const b = input.business
  const currency = b?.currency ?? input.team?.currency ?? 'INR'
  const facts: Record<string, unknown> = {
    workspace: meta.workspace,
    period: { from: meta.from, to: meta.to, comparedWith: b ? { from: previousFrom(meta.from, meta.to), to: previousTo(meta.from) } : null },
    currency,
  }
  if (b) {
    const c = b.current
    const p = b.previous
    facts.business = {
      now: { leads: c.leads, repliedTo: c.replied, inPipeline: c.inPipeline, leadsWon: c.wonLeads, dealsWon: c.dealsWon, revenue: round(c.revenue), adLeads: c.adLeads, adSpend: round(c.adSpend), messageFees: round(c.messageFees) },
      before: { leads: p.leads, repliedTo: p.replied, leadsWon: p.wonLeads, dealsWon: p.dealsWon, revenue: round(p.revenue), adSpend: round(p.adSpend) },
      replyRatePercent: percent(c.replied, c.leads),
      costPerAdLead: costPer(c.adSpend, c.adLeads) == null ? null : round(costPer(c.adSpend, c.adLeads) ?? 0),
      adCurrency: b.adCurrency ?? currency,
      openPipeline: { deals: b.openPipeline.deals, value: round(b.openPipeline.value) },
      sources: b.bySource.slice(0, 10).map((s) => ({ source: sourceName(s.source), leads: s.leads, repliedTo: s.replied, leadsWon: s.wonLeads, dealsWon: s.dealsWon, revenue: round(s.revenue) })),
      campaigns: [...b.byCampaign].sort((x, y) => y.spend - x.spend || y.leads - x.leads).slice(0, 10).map((x) => ({
        name: x.name || x.key, leads: x.leads, leadsWon: x.wonLeads, dealsWon: x.dealsWon, revenue: round(x.revenue), spend: round(x.spend), clicks: x.clicks,
      })),
      openDealsByStage: b.pipeline.slice(0, 15).map((s) => ({ pipeline: s.pipeline, stage: s.stage, deals: s.deals, value: round(s.value) })),
    }
  }
  const t = input.team
  if (t) {
    facts.team = {
      replyTargetMinutes: t.replyTargetMinutes,
      members: [...t.members].sort((x, y) => y.newChats - x.newChats).slice(0, 20).map((m) => ({
        name: m.name ?? 'Unnamed',
        role: m.role,
        newChats: m.newChats,
        openChats: m.openChats,
        replies: m.replies,
        typicalReplyMinutes: m.medianMinutes == null ? null : round(m.medianMinutes, 1),
        leadsWithNoReply: m.untouched,
        followUpsOverdue: m.followUpsOverdue,
        dealsWon: m.dealsWon,
        wonValue: round(m.wonValue),
        dealsLost: m.dealsLost,
        calls: m.calls,
      })),
      unassigned: t.unassigned ? { openChats: t.unassigned.openChats, leadsWithNoReply: t.unassigned.untouched, followUpsOverdue: t.unassigned.followUpsOverdue } : null,
      aiReplies: t.ai?.replies ?? null,
    }
  }
  if (input.templates && input.templates.templates.length) {
    facts.templates = scoreTemplates(input.templates.templates).slice(0, 12).map((s) => ({
      name: s.name,
      language: s.language,
      category: s.category,
      sent: s.sent,
      failed: s.failed,
      delivered: s.delivered,
      readPercent: s.delivered ? round(s.rates.read * 100) : null,
      replyPercent: s.delivered ? round(s.rates.reply * 100) : null,
      optOuts: s.optOuts,
      converted: s.converted,
      score: s.score,
    }))
  }
  const h = input.health
  if (h) {
    facts.health = {
      messageWallet: { balance: round(h.wallets.message.balance), used30d: round(h.wallets.message.used30d), daysLeft: daysLeft(h.wallets.message.balance, h.wallets.message.used30d) },
      aiWallet: { credits: round(h.wallets.ai.topupCredits + h.wallets.ai.planCredits), used30d: round(h.wallets.ai.used30d) },
      whatsappNumber: h.number ? { status: h.number.status, quality: h.number.quality } : null,
      messages: { sent: h.messages.outgoing, failed: h.messages.failed, topErrors: h.messages.topErrors.slice(0, 3).map((e) => `${e.title}${e.code ? ` (${e.code})` : ''}: ${e.count}`) },
      broadcasts: { count: h.broadcasts.count, recipients: h.broadcasts.recipients, delivered: h.broadcasts.delivered, read: h.broadcasts.read, replied: h.broadcasts.replied, failed: h.broadcasts.failed },
      automations: { runs: h.automations.runs, failed: h.automations.failed },
      flows: { runs: h.flows.runs, completed: h.flows.completed, failed: h.flows.failed },
      leadForms: { received: h.leadForms.received, errors: h.leadForms.errors },
    }
  }
  if (input.stages && input.stages.pipelines.length) {
    facts.pipelines = input.stages.pipelines.slice(0, 5).map((p) => ({
      name: p.name,
      newDeals: p.newDeals,
      won: p.won,
      lost: p.lost,
      daysToWin: p.daysToWin == null ? null : round(p.daysToWin, 1),
      stages: p.stages.slice(0, 12).map((s) => ({ name: s.name, entered: s.entered, openNow: s.openNow, typicalDays: s.medianDays == null ? null : round(s.medianDays, 1), lost: s.lost, won: s.won })),
    }))
  }
  return facts
}

function previousFrom(from: string, to: string): string {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return new Date(Date.parse(`${from}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
}
function previousTo(from: string): string {
  return new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

// ------------------------------------------------------------
// Prompts
// ------------------------------------------------------------

/** What each finding means, for the AI (the app shows its own words). */
const KIND_MEANING: Record<SignalKind, string> = {
  number_problem: 'the WhatsApp number is not connected or its quality rating is low',
  message_wallet_low: 'the message wallet is empty or nearly empty, so template messages will stop',
  ai_wallet_low: 'the AI wallet is running low',
  messages_failing: 'many outgoing messages were not delivered',
  untouched_leads: 'leads that have had no reply at all',
  unassigned_leads: 'leads with no teammate assigned and no reply',
  overdue_follow_ups: 'follow-ups that are past their time',
  slow_replies: 'a teammate replies much slower than the reply target',
  low_reply_rate: 'a low share of new leads got a reply',
  leads_down: 'fewer new leads than the period before',
  revenue_down: 'less revenue won than the period before',
  costly_campaign: 'an ad campaign costs far more per lead than the others, or brings none',
  quiet_source: 'a lead source brings many leads but no deals',
  template_weak: 'a template gets far fewer replies than the best one',
  template_opt_outs: 'a template makes people reply STOP or block',
  stage_leak: 'the pipeline stage where most deals are lost',
  stage_slow: 'a pipeline stage where deals wait a long time',
  automations_failing: 'automation runs are failing',
  best_source: 'the lead source that turns leads into deals best',
  best_template: 'the template that works best',
  leads_up: 'more new leads than the period before',
  revenue_up: 'more revenue won than the period before',
}

export function languageName(locale: string): string {
  const names: Record<string, string> = {
    en: 'English', hi: 'Hindi', bn: 'Bengali', mr: 'Marathi', ta: 'Tamil', te: 'Telugu', gu: 'Gujarati', kn: 'Kannada',
    ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu', pt: 'Portuguese', es: 'Spanish', ko: 'Korean',
  }
  return names[locale] ?? 'English'
}

export function advisorPrompt(args: { facts: Record<string, unknown>; signals: readonly Signal[]; locale: string; brand: string }): {
  systemPrompt: string
  messages: ChatMessage[]
} {
  const language = languageName(args.locale)
  const systemPrompt = [
    `You are the business advisor inside ${args.brand}, a WhatsApp CRM used by small and medium businesses.`,
    'You get a workspace\'s numbers for a period and a list of findings worked out from them.',
    `Pick the findings that matter most for growing this business (at most ${MAX_TIPS}), most important first, and explain each in plain, friendly words a busy shop owner understands.`,
    'Rules:',
    '- Use only numbers that appear in the data. Never make up or estimate numbers, names or causes you cannot see.',
    '- Each tip says what is happening (with its number) and one concrete next step the team can do this week inside the CRM.',
    '- Keep each tip to 1-3 short sentences. No jargon, no markdown, no emojis.',
    '- Include at least one thing that is working, if there is one, so they can do more of it.',
    '- If the numbers are too small to judge, say so in the summary instead of guessing.',
    `- Write in ${language}${language === 'English' ? '' : ' (its own script; keep names, template names and numbers as they are)'}.`,
    'Reply with JSON only, no other text:',
    '{"summary":"2-3 sentences on how the period went","tips":[{"signal":"<finding id>","title":"<at most 8 words>","advice":"<1-3 sentences>"}]}',
  ].join('\n')
  const findings = args.signals.map((s) => ({ id: s.id, means: KIND_MEANING[s.kind], severity: s.severity, numbers: s.values }))
  const messages: ChatMessage[] = [
    {
      role: 'user',
      content: `Numbers:\n${JSON.stringify(args.facts)}\n\nFindings:\n${JSON.stringify(findings.length ? findings : [])}${findings.length ? '' : '\n(No findings: keep tips empty and say in the summary what to watch.)'}`,
    },
  ]
  return { systemPrompt, messages }
}

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** Reads the AI's answer. Unknown findings are dropped; null when it isn't usable at all. */
export function parseAdvice(text: string, signals: readonly Signal[]): { summary: string; tips: Tip[] } | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { summary?: unknown; tips?: unknown }
  const summary = clip(r.summary, 800)
  const known = new Set(signals.map((s) => s.id))
  const seen = new Set<string>()
  const tips: Tip[] = []
  for (const item of Array.isArray(r.tips) ? r.tips : []) {
    if (!item || typeof item !== 'object') continue
    const tip = item as { signal?: unknown; title?: unknown; advice?: unknown }
    const id = typeof tip.signal === 'string' ? tip.signal.trim() : ''
    if (!known.has(id) || seen.has(id)) continue
    const advice = clip(tip.advice, 600)
    if (!advice) continue
    seen.add(id)
    tips.push({ signal: id, title: clip(tip.title, 90) || undefined, advice })
    if (tips.length >= MAX_TIPS) break
  }
  if (!summary && !tips.length) return null
  return { summary, tips }
}

export const MAX_QUESTION = 500
export const MAX_HISTORY = 6

export function askPrompt(args: {
  facts: Record<string, unknown>
  question: string
  history: readonly ChatMessage[]
  brand: string
}): { systemPrompt: string; messages: ChatMessage[] } {
  const systemPrompt = [
    `You are the business advisor inside ${args.brand}, a WhatsApp CRM. An owner or admin asks about their workspace's numbers.`,
    'Answer only from the numbers below. If the answer needs numbers that are not there, say so plainly and name the Reports tab (Business, Team, Compare, Stages, Health) or the Templates → Performance page that shows it.',
    'Never make up numbers. Round sensibly. Be direct: answer first, then one practical suggestion if useful.',
    'Reply in the same language and style as the question (Hinglish gets Hinglish, Hindi gets Hindi). At most 120 words, no markdown tables.',
    '',
    `Numbers:\n${JSON.stringify(args.facts)}`,
  ].join('\n')
  const history = args.history
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
  return { systemPrompt, messages: [...history, { role: 'user', content: args.question.slice(0, MAX_QUESTION) }] }
}

// ------------------------------------------------------------
// Stored advice, as the page reads it
// ------------------------------------------------------------

export interface AdvisorReport {
  id: string
  createdAt: string
  createdBy: string | null
  from: string
  to: string
  ai: boolean
  aiSkipped: 'no_ai' | 'no_balance' | 'blocked' | 'failed' | null
  summary: string | null
  signals: Signal[]
  tips: Tip[]
}

const SKIPPED = ['no_ai', 'no_balance', 'blocked', 'failed'] as const

export function parseAdvisorReport(raw: unknown): AdvisorReport | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string') return null
  const signals = (Array.isArray(r.signals) ? r.signals : [])
    .filter((s): s is Signal => !!s && typeof s === 'object' && typeof (s as Signal).id === 'string' && (SIGNAL_KINDS as readonly string[]).includes((s as Signal).kind))
    .map((s) => ({ ...s, values: s.values && typeof s.values === 'object' ? s.values : {}, href: typeof s.href === 'string' && s.href.startsWith('/') ? s.href : '/reports' }))
  const ids = new Set(signals.map((s) => s.id))
  const tips = (Array.isArray(r.tips) ? r.tips : [])
    .filter((t): t is Tip => !!t && typeof t === 'object' && typeof (t as Tip).signal === 'string' && ids.has((t as Tip).signal))
  // Reads a database row, or advice the API already read (the page gets the latter).
  const createdBy = r.created_by ?? r.createdBy
  const skipped = r.ai_skipped ?? r.aiSkipped
  return {
    id: r.id,
    createdAt: String(r.created_at ?? r.createdAt ?? ''),
    createdBy: typeof createdBy === 'string' ? createdBy : null,
    from: String(r.period_from ?? r.from ?? ''),
    to: String(r.period_to ?? r.to ?? ''),
    ai: r.ai === true,
    aiSkipped: (SKIPPED as readonly string[]).includes(String(skipped)) ? (skipped as AdvisorReport['aiSkipped']) : null,
    summary: typeof r.summary === 'string' && r.summary ? r.summary : null,
    signals,
    tips,
  }
}
