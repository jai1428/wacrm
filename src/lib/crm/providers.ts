/**
 * CRM sync (roadmap #30): one small client per CRM. Each can find or
 * create a person by phone (updating name and email) and add a note.
 * Keys come from the workspace's crm_connections row, decrypted on the
 * server only.
 */

export type CrmProvider = 'hubspot' | 'zoho' | 'leadsquared'

export const CRM_PROVIDERS: { id: CrmProvider; label: string }[] = [
  { id: 'hubspot', label: 'HubSpot' },
  { id: 'zoho', label: 'Zoho CRM' },
  { id: 'leadsquared', label: 'LeadSquared' },
]

/** Zoho data centres: accounts host and the API host. */
export const ZOHO_REGIONS = [
  { id: 'in', label: 'India (zoho.in)' },
  { id: 'com', label: 'US (zoho.com)' },
  { id: 'eu', label: 'Europe (zoho.eu)' },
  { id: 'com.au', label: 'Australia (zoho.com.au)' },
  { id: 'jp', label: 'Japan (zoho.jp)' },
  { id: 'sa', label: 'Saudi Arabia (zoho.sa)' },
  { id: 'ca', label: 'Canada (zohocloud.ca)' },
] as const

export function zohoAccountsHost(region: string): string {
  return region === 'ca' ? 'https://accounts.zohocloud.ca' : `https://accounts.zoho.${region}`
}

export interface CrmPerson {
  phone: string
  name: string
  email: string
}

export interface CrmClient {
  /** Checks the keys work; returns a problem or null. */
  check(): Promise<string | null>
  /** Finds the person by phone (or creates them) and returns the CRM id. */
  upsert(p: CrmPerson, knownId?: string | null): Promise<string>
  addNote(remoteId: string, text: string): Promise<void>
}

export class CrmError extends Error {
  /** The keys stopped working: stop syncing until they're fixed. */
  readonly auth: boolean
  constructor(message: string, auth = false) {
    super(message)
    this.auth = auth
  }
}

/** Splits "Asha Rao" into first and last; a phone-only contact gets the phone as last name. */
export function splitName(name: string, phone: string): { first: string; last: string } {
  const clean = name.trim()
  if (!clean || clean.replace(/\D/g, '') === phone.replace(/\D/g, '')) return { first: '', last: phone }
  const parts = clean.split(/\s+/)
  if (parts.length === 1) return { first: '', last: parts[0] }
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] }
}

/** +919876543210 → +91-9876543210 (LeadSquared's preferred form). */
export function dashedPhone(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) return `+91-${d.slice(2)}`
  return `+${d}`
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return { raw: text.slice(0, 300) }
  }
}

function msgOf(json: unknown, fallback: string): string {
  const j = (json ?? {}) as Record<string, unknown>
  const m = j.message ?? j.ExceptionMessage ?? j.Message ?? (Array.isArray(j.data) ? (j.data[0] as Record<string, unknown>)?.message : undefined)
  return (typeof m === 'string' && m ? m : fallback).slice(0, 300)
}

/** HubSpot notes are HTML: escape and keep line breaks. */
export function htmlLines(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .split('\n')
    .join('<br>')
}

// ─── HubSpot (private app) ─────────────────────────────────────────────

export function hubspotClient(access: string): CrmClient {
  const base = 'https://api.hubapi.com'
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      cache: 'no-store',
    })
    const json = await readJson(res)
    if (res.status === 401 || res.status === 403) throw new CrmError('HubSpot did not accept the access key. Check the private app and its scopes.', true)
    if (!res.ok) throw new CrmError(`HubSpot: ${msgOf(json, `error ${res.status}`)}`)
    return json as Record<string, unknown>
  }
  const props = (p: CrmPerson) => {
    const { first, last } = splitName(p.name, p.phone)
    const out: Record<string, string> = { phone: p.phone, lastname: last }
    if (first) out.firstname = first
    if (p.email) out.email = p.email
    return out
  }
  return {
    async check() {
      try {
        await call('/crm/v3/objects/contacts?limit=1')
        return null
      } catch (e) {
        return e instanceof Error ? e.message : 'HubSpot check failed.'
      }
    },
    async upsert(p, knownId) {
      let id = knownId ?? null
      if (!id) {
        const digits = p.phone.replace(/\D/g, '')
        const filters = [p.phone, digits, digits.length > 10 ? digits.slice(-10) : null]
          .filter((v): v is string => !!v)
          .flatMap((v) => [
            { filters: [{ propertyName: 'phone', operator: 'EQ', value: v }] },
            { filters: [{ propertyName: 'mobilephone', operator: 'EQ', value: v }] },
          ])
        if (p.email) filters.push({ filters: [{ propertyName: 'email', operator: 'EQ', value: p.email }] })
        const found = await call('/crm/v3/objects/contacts/search', {
          method: 'POST',
          body: JSON.stringify({ filterGroups: filters.slice(0, 5), properties: ['phone'], limit: 1 }),
        })
        const first = Array.isArray(found.results) ? (found.results[0] as { id?: string } | undefined) : undefined
        id = first?.id ?? null
      }
      if (id) {
        const body = props(p)
        // Don't overwrite a real name with the phone number.
        if (body.lastname === p.phone) delete body.lastname
        await call(`/crm/v3/objects/contacts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ properties: body }) })
        return id
      }
      const created = await call('/crm/v3/objects/contacts', { method: 'POST', body: JSON.stringify({ properties: props(p) }) })
      if (typeof created.id !== 'string') throw new CrmError('HubSpot did not return the new contact.')
      return created.id
    },
    async addNote(remoteId, text) {
      await call('/crm/v3/objects/notes', {
        method: 'POST',
        body: JSON.stringify({
          properties: { hs_note_body: htmlLines(text).slice(0, 60000), hs_timestamp: new Date().toISOString() },
          associations: [{ to: { id: remoteId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }],
        }),
      })
    },
  }
}

// ─── Zoho CRM (Self Client) ────────────────────────────────────────────

export interface ZohoSettings {
  region: string
  module: 'Leads' | 'Contacts'
  api_domain: string
}

/** Exchanges a Self Client grant code for a long-lived refresh key. */
export async function zohoExchange(region: string, clientId: string, clientKey: string, code: string): Promise<{ refresh: string; apiDomain: string } | { error: string }> {
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, client_secret: clientKey, code })
  const res = await fetch(`${zohoAccountsHost(region)}/oauth/v2/token`, { method: 'POST', body, cache: 'no-store' })
  const json = (await readJson(res)) as Record<string, unknown> | null
  const refresh = json?.refresh_token
  if (!res.ok || typeof refresh !== 'string') {
    const err = typeof json?.error === 'string' ? json.error : ''
    return {
      error:
        err === 'invalid_code'
          ? 'Zoho says the grant code is wrong or expired. Generate a new one (valid for a few minutes) and try again.'
          : err === 'invalid_client'
            ? 'Zoho did not accept the client ID and secret. Check the data centre too.'
            : `Zoho: ${err || `error ${res.status}`}`,
    }
  }
  const apiDomain = typeof json?.api_domain === 'string' && /^https:\/\/[a-z0-9.-]+$/i.test(json.api_domain) ? json.api_domain : `https://www.zohoapis.${region}`
  return { refresh, apiDomain }
}

/** A fresh Zoho access key from the refresh key (valid one hour). */
export async function zohoAccess(region: string, clientId: string, clientKey: string, refresh: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientKey, refresh_token: refresh })
  const res = await fetch(`${zohoAccountsHost(region)}/oauth/v2/token`, { method: 'POST', body, cache: 'no-store' })
  const json = (await readJson(res)) as Record<string, unknown> | null
  if (!res.ok || typeof json?.access_token !== 'string') throw new CrmError('Zoho stopped accepting this connection. Connect Zoho again.', true)
  return json.access_token
}

export function zohoClient(settings: ZohoSettings, access: string): CrmClient {
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${settings.api_domain}/crm/v8${path}`, {
      ...init,
      headers: { Authorization: `Zoho-oauthtoken ${access}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      cache: 'no-store',
    })
    if (res.status === 204) return {} as Record<string, unknown>
    const json = await readJson(res)
    if (res.status === 401) throw new CrmError('Zoho stopped accepting this connection. Connect Zoho again.', true)
    if (!res.ok) throw new CrmError(`Zoho: ${msgOf(json, `error ${res.status}`)}`)
    return json as Record<string, unknown>
  }
  const record = (p: CrmPerson, update: boolean) => {
    const { first, last } = splitName(p.name, p.phone)
    const out: Record<string, string> = { Phone: p.phone }
    if (!update || last !== p.phone) out.Last_Name = last
    if (first) out.First_Name = first
    if (p.email) out.Email = p.email
    if (!update && settings.module === 'Leads') out.Lead_Source = 'WhatsApp'
    return out
  }
  const idOf = (json: Record<string, unknown>) => {
    const d = Array.isArray(json.data) ? (json.data[0] as Record<string, unknown>) : undefined
    const details = (d?.details ?? {}) as Record<string, unknown>
    if (d?.status === 'error') throw new CrmError(`Zoho: ${msgOf(d, 'could not save the record')}`)
    return typeof details.id === 'string' ? details.id : typeof d?.id === 'string' ? d.id : null
  }
  return {
    async check() {
      try {
        await call(`/${settings.module}?fields=Last_Name&per_page=1`)
        return null
      } catch (e) {
        return e instanceof Error ? e.message : 'Zoho check failed.'
      }
    },
    async upsert(p, knownId) {
      let id = knownId ?? null
      if (!id) {
        const found = await call(`/${settings.module}/search?phone=${encodeURIComponent(p.phone)}&fields=Phone&per_page=1`)
        const first = Array.isArray(found.data) ? (found.data[0] as { id?: string } | undefined) : undefined
        id = first?.id ?? null
      }
      if (id) {
        await call(`/${settings.module}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ data: [record(p, true)] }) })
        return id
      }
      const created = idOf(await call(`/${settings.module}`, { method: 'POST', body: JSON.stringify({ data: [record(p, false)] }) }))
      if (!created) throw new CrmError('Zoho did not return the new record.')
      return created
    },
    async addNote(remoteId, text) {
      await call(`/${settings.module}/${encodeURIComponent(remoteId)}/Notes`, {
        method: 'POST',
        body: JSON.stringify({ data: [{ Note_Title: 'WhatsApp chat (Metawox)', Note_Content: text.slice(0, 30000) }] }),
      })
    },
  }
}

// ─── LeadSquared (access key + secret key) ─────────────────────────────

export function leadsquaredClient(host: string, accessKey: string, secretKey: string): CrmClient {
  const url = (path: string) =>
    `https://${host}/v2/${path}${path.includes('?') ? '&' : '?'}accessKey=${encodeURIComponent(accessKey)}&secretKey=${encodeURIComponent(secretKey)}`
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(url(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
    const json = await readJson(res)
    if (res.status === 401 || res.status === 403) throw new CrmError('LeadSquared did not accept the access key and secret key.', true)
    if (!res.ok) throw new CrmError(`LeadSquared: ${msgOf(json, `error ${res.status}`)}`)
    return json
  }
  return {
    async check() {
      try {
        await call('LeadManagement.svc/LeadsMetaData.Get')
        return null
      } catch (e) {
        return e instanceof Error ? e.message : 'LeadSquared check failed.'
      }
    },
    async upsert(p) {
      const { first, last } = splitName(p.name, p.phone)
      const attrs: { Attribute: string; Value: string }[] = [{ Attribute: 'Phone', Value: dashedPhone(p.phone) }]
      if (first) attrs.push({ Attribute: 'FirstName', Value: first })
      if (last !== p.phone) attrs.push({ Attribute: 'LastName', Value: last })
      if (p.email) attrs.push({ Attribute: 'EmailAddress', Value: p.email })
      attrs.push({ Attribute: 'SearchBy', Value: 'Phone' })
      const json = (await call('LeadManagement.svc/Lead.CreateOrUpdate', attrs)) as { Status?: string; Message?: { Id?: string; RelatedId?: string } } | null
      const id = json?.Message?.Id ?? json?.Message?.RelatedId
      if (json?.Status !== 'Success' || typeof id !== 'string') throw new CrmError(`LeadSquared: ${msgOf(json, 'could not save the lead')}`)
      return id
    },
    async addNote(remoteId, text) {
      await call('LeadManagement.svc/CreateNote', { RelatedProspectId: remoteId, Note: text.slice(0, 10000) })
    },
  }
}

// ─── Chat notes ────────────────────────────────────────────────────────

export interface ChatLine {
  at: string
  from: 'customer' | 'agent' | 'bot'
  type: string
  text: string | null
  template: string | null
}

/** One note for a stretch of chat, oldest first, in IST. */
export function chatNote(lines: ChatLine[], timeZone = 'Asia/Kolkata'): string {
  const fmt = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  const who = { customer: 'Customer', agent: 'Team', bot: 'Bot' } as const
  const body = lines.map((l) => {
    const what =
      l.type === 'template'
        ? `[Template: ${l.template ?? 'message'}]${l.text ? ` ${l.text}` : ''}`
        : l.text?.trim()
          ? l.text.trim()
          : `[${l.type}]`
    return `${fmt.format(new Date(l.at))} ${who[l.from] ?? 'Team'}: ${what.replace(/\s*\n\s*/g, ' ').slice(0, 1000)}`
  })
  return [`WhatsApp chat from Metawox (${lines.length} message${lines.length === 1 ? '' : 's'})`, '', ...body].join('\n')
}
