// Meta Lead Ads (roadmap #72): catching up on leads the webhook missed
// (scheduler) and importing a form's past leads (button). Server only.

import type { SupabaseClient } from '@supabase/supabase-js'

import { loadPageByPageId, loadPageForWorkspace, type MessengerPageRow } from '@/lib/messenger/server'

import { explainLeadAdsError, fetchFormLeads } from './api'
import { IMPORT_DAYS, pollSince } from './leads'
import { FORM_COLUMNS, processLead, type FormRow } from './server'

export interface RunResult {
  ok: boolean
  processed: number
  added: number
  done: boolean
  error?: string
}

async function runLeads(
  db: SupabaseClient,
  page: MessengerPageRow,
  form: FormRow,
  sinceUnix: number,
  via: 'poll' | 'import',
  deadline: number,
): Promise<RunResult> {
  let leads
  try {
    leads = await fetchFormLeads(page.token, form.form_id, sinceUnix)
  } catch (err) {
    return { ok: false, processed: 0, added: 0, done: false, error: explainLeadAdsError(err) }
  }
  // Oldest first, so an import that runs out of time resumes in order.
  leads.sort((a, b) => String(a.created_time ?? '').localeCompare(String(b.created_time ?? '')))
  let processed = 0
  let added = 0
  for (const lead of leads) {
    if (Date.now() > deadline) return { ok: true, processed, added, done: false }
    const out = await processLead(db, page, lead.id, form.form_id, via, lead)
    processed++
    if (out.status !== 'duplicate') added++
  }
  return { ok: true, processed, added, done: true }
}

/** Scheduler: every switched-on form of every subscribed Page, last 2 days. */
export async function pollAll(db: SupabaseClient, budgetMs = 45_000): Promise<{ forms: number; added: number; failed: number }> {
  const deadline = Date.now() + budgetMs
  const { data } = await db
    .from('lead_ad_forms')
    .select(FORM_COLUMNS)
    .eq('enabled', true)
    .order('last_polled_at', { ascending: true, nullsFirst: true })
    .limit(200)
  const pages = new Map<string, MessengerPageRow | null>()
  let forms = 0
  let added = 0
  let failed = 0
  for (const form of (data ?? []) as FormRow[]) {
    if (Date.now() > deadline) break
    if ((form.status ?? '').toUpperCase() === 'ARCHIVED') continue
    if (!pages.has(form.page_id)) pages.set(form.page_id, await loadPageByPageId(db, form.page_id))
    const page = pages.get(form.page_id)
    if (!page || page.status !== 'connected' || page.account_id !== form.account_id) continue
    const res = await runLeads(db, page, form, pollSince(form.last_polled_at), 'poll', deadline)
    forms++
    added += res.added
    if (!res.ok) failed++
    if (res.done) await db.from('lead_ad_forms').update({ last_polled_at: new Date().toISOString() }).eq('id', form.id)
  }
  return { forms, added, failed }
}

/** "Import past leads" for one form: the last 90 days, resumable. */
export async function importForm(db: SupabaseClient, accountId: string, formRowId: string, budgetMs = 45_000): Promise<RunResult> {
  const page = await loadPageForWorkspace(db, accountId)
  if (!page || page.status !== 'connected') return { ok: false, processed: 0, added: 0, done: false, error: 'not_connected' }
  const { data } = await db.from('lead_ad_forms').select(FORM_COLUMNS).eq('account_id', accountId).eq('id', formRowId).maybeSingle()
  const form = data as FormRow | null
  if (!form) return { ok: false, processed: 0, added: 0, done: false, error: 'not_found' }
  const since = Math.floor((Date.now() - IMPORT_DAYS * 86_400_000) / 1000)
  const res = await runLeads(db, page, form, since, 'import', Date.now() + budgetMs)
  if (res.done) await db.from('lead_ad_forms').update({ imported_at: new Date().toISOString() }).eq('id', form.id)
  return res
}
