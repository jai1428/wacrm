// Meta Lead Ads (roadmap #72): pure helpers, no I/O.
//
// A Facebook or Instagram lead form on a workspace's connected Page sends
// a "leadgen" change to the Page webhook. We then read the lead from the
// Graph API and turn its answers into a contact.

import { normalizePhone } from '@/lib/integrations/inbound'

/** One "leadgen" change from the Page webhook. */
export interface LeadgenEvent {
  pageId: string
  leadgenId: string
  formId: string
  adId: string | null
  createdTime: number | null
}

const ID = /^\d{5,30}$/

/** Reads the leadgen changes in a Page webhook delivery. */
export function parseLeadgenWebhook(body: unknown): LeadgenEvent[] {
  if (!body || typeof body !== 'object' || (body as { object?: unknown }).object !== 'page') return []
  const entries = (body as { entry?: unknown }).entry
  if (!Array.isArray(entries)) return []
  const out: LeadgenEvent[] = []
  const seen = new Set<string>()
  for (const e of entries) {
    const changes = e && typeof e === 'object' ? (e as { changes?: unknown }).changes : null
    if (!Array.isArray(changes)) continue
    for (const c of changes) {
      if (!c || typeof c !== 'object' || (c as { field?: unknown }).field !== 'leadgen') continue
      const v = (c as { value?: Record<string, unknown> }).value ?? {}
      const leadgenId = String(v.leadgen_id ?? '')
      const pageId = String(v.page_id ?? (e as { id?: unknown }).id ?? '')
      const formId = String(v.form_id ?? '')
      if (!ID.test(leadgenId) || !ID.test(pageId) || !ID.test(formId) || seen.has(leadgenId)) continue
      seen.add(leadgenId)
      const adId = v.ad_id != null && ID.test(String(v.ad_id)) ? String(v.ad_id) : null
      const created = Number(v.created_time)
      out.push({ pageId, leadgenId, formId, adId, createdTime: Number.isFinite(created) && created > 0 ? created : null })
    }
  }
  return out
}

/** A lead as the Graph API returns it. */
export interface GraphLead {
  id: string
  created_time?: string
  field_data?: { name?: string; values?: unknown[] }[]
  ad_id?: string
  ad_name?: string
  adset_id?: string
  adset_name?: string
  campaign_id?: string
  campaign_name?: string
  form_id?: string
  platform?: string
  is_organic?: boolean
}

/** A form question as the Graph API returns it. */
export interface FormQuestion {
  key: string
  label?: string
  type?: string
}

export interface LeadAnswer {
  key: string
  label: string
  value: string
}

export interface LeadContact {
  name: string
  phone: string | null
  rawPhone: string
  email: string
  city: string
  answers: LeadAnswer[]
}

const NAME_KEYS = ['full_name', 'name']
const FIRST_KEYS = ['first_name']
const LAST_KEYS = ['last_name']
const PHONE_KEYS = ['phone_number', 'phone', 'mobile_number', 'mobile', 'whatsapp_number', 'whatsapp', 'contact_number']
const EMAIL_KEYS = ['email', 'work_email', 'email_address']
const CITY_KEYS = ['city']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** "what_is_your_budget?" → "What is your budget?" */
export function humanizeKey(key: string): string {
  const s = key.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? s[0].toUpperCase() + s.slice(1) : key
}

function answerValue(values: unknown[] | undefined): string {
  return (values ?? [])
    .map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : ''))
    .filter(Boolean)
    .join(', ')
    .replace(/_/g, ' ')
    .trim()
    .slice(0, 1000)
}

/** Pulls name, phone, email and city out of a lead, plus every answer. */
export function extractLead(fields: GraphLead['field_data'], questions: FormQuestion[] = [], countryCode = '91'): LeadContact {
  const labels = new Map(questions.map((q) => [q.key, q.label?.trim() || humanizeKey(q.key)]))
  const answers: LeadAnswer[] = []
  const byKey = new Map<string, string>()
  for (const f of fields ?? []) {
    const key = String(f.name ?? '').trim()
    if (!key) continue
    // Phone and email values keep their characters (no "_" → " ").
    const raw = (f.values ?? []).map((v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')).filter(Boolean).join(', ').trim()
    const value = PHONE_KEYS.includes(key.toLowerCase()) || EMAIL_KEYS.includes(key.toLowerCase()) ? raw.slice(0, 200) : answerValue(f.values)
    if (!value) continue
    byKey.set(key.toLowerCase(), value)
    answers.push({ key, label: labels.get(key) ?? humanizeKey(key), value })
  }
  const pick = (keys: string[]) => keys.map((k) => byKey.get(k)).find((v) => v) ?? ''
  const name = (pick(NAME_KEYS) || [pick(FIRST_KEYS), pick(LAST_KEYS)].filter(Boolean).join(' ')).slice(0, 120)
  const rawPhone = pick(PHONE_KEYS)
  const email = pick(EMAIL_KEYS).toLowerCase()
  return {
    name,
    rawPhone,
    phone: rawPhone ? normalizePhone(rawPhone, countryCode) : null,
    email: EMAIL.test(email) ? email : '',
    city: pick(CITY_KEYS).slice(0, 120),
    answers,
  }
}

/** Keys the contact card already shows; the rest are "other answers". */
export const CONTACT_KEYS = new Set([...NAME_KEYS, ...FIRST_KEYS, ...LAST_KEYS, ...PHONE_KEYS, ...EMAIL_KEYS])

/** The answers that aren't name, phone or email, as one readable block. */
export function answersText(answers: LeadAnswer[]): string {
  return answers
    .filter((a) => !CONTACT_KEYS.has(a.key.toLowerCase()))
    .map((a) => `${a.label}: ${a.value}`)
    .join('\n')
    .slice(0, 4000)
}

export type LeadPlatform = 'facebook' | 'instagram'

export function leadPlatform(platform: string | undefined | null): LeadPlatform {
  return (platform ?? '').toLowerCase() === 'ig' || (platform ?? '').toLowerCase() === 'instagram' ? 'instagram' : 'facebook'
}

/** contacts.lead_source for a lead form lead. */
export function leadSource(platform: string | undefined | null): 'facebook_lead_form' | 'instagram_lead_form' {
  return leadPlatform(platform) === 'instagram' ? 'instagram_lead_form' : 'facebook_lead_form'
}

/** Settings for one form, as stored (lead_ad_forms). */
export interface FormSettings {
  enabled: boolean
  tagNames: string[]
  /** form question key → contact custom field id */
  fieldMap: Record<string, string>
  /** Optional WhatsApp template greeting; off when null. */
  template: { id: string; name: string; language: string; params: unknown[] } | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function asFormSettings(row: { enabled?: unknown; tag_names?: unknown; field_map?: unknown; template?: unknown }): FormSettings {
  const map: Record<string, string> = {}
  if (row.field_map && typeof row.field_map === 'object') {
    for (const [k, v] of Object.entries(row.field_map as Record<string, unknown>)) {
      if (typeof v === 'string' && UUID.test(v) && k.length <= 200) map[k] = v
    }
  }
  const t = row.template as FormSettings['template'] | null
  return {
    enabled: row.enabled !== false,
    tagNames: Array.isArray(row.tag_names) ? (row.tag_names as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim() !== '').slice(0, 20) : [],
    fieldMap: map,
    template: t && typeof t === 'object' && typeof t.name === 'string' && typeof t.language === 'string' ? { ...t, params: Array.isArray(t.params) ? t.params : [] } : null,
  }
}

/**
 * The flat record a template variable or an outgoing webhook reads:
 * name, phone, email, city, form, campaign and ad, and every answer by
 * its question key.
 */
export function leadRecord(lead: GraphLead, contact: LeadContact, formName: string | null): Record<string, string> {
  const rec: Record<string, string> = {
    name: contact.name,
    phone: contact.phone ?? contact.rawPhone,
    email: contact.email,
    city: contact.city,
    form_name: formName ?? '',
    campaign_name: lead.campaign_name ?? '',
    adset_name: lead.adset_name ?? '',
    ad_name: lead.ad_name ?? '',
    platform: leadPlatform(lead.platform),
  }
  for (const a of contact.answers) if (!(a.key in rec)) rec[a.key] = a.value
  return rec
}

/** Facebook's time filter wants unix seconds; look back a little to be safe. */
export function pollSince(lastPolledAt: string | null, now: Date = new Date(), maxDays = 2): number {
  const floor = now.getTime() - maxDays * 86_400_000
  const last = lastPolledAt ? new Date(lastPolledAt).getTime() - 60 * 60_000 : floor
  return Math.floor(Math.max(floor, Number.isFinite(last) ? last : floor) / 1000)
}

/** Lead forms keep leads for 90 days; an import reads that far back. */
export const IMPORT_DAYS = 90
