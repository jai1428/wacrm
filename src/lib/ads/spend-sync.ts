// Ad spend (roadmap #61): pull daily spend from Meta into ad_spend_daily.

import type { SupabaseClient } from '@supabase/supabase-js'

import { loadWaConnection } from '@/lib/calls/meta'
import { decrypt } from '@/lib/whatsapp/encryption'
import { fetchDailySpend } from './spend-api'
import type { SpendRow } from './spend'
import { dayIn, historyChunks, historyStart } from './spend'

export interface SpendSettings {
  adAccountId: string
  accountName: string | null
  currency: string | null
  timezone: string | null
  hasOwnAccess: boolean
  lastSyncedAt: string | null
  lastError: string | null
  connectedAt: string
  /** Oldest day read when the full history was loaded; null if only recent days. */
  historyFrom: string | null
}

interface SettingsRow {
  ad_account_id: string
  own_access: string | null
  account_name: string | null
  currency: string | null
  timezone: string | null
  connected_at: string
  last_synced_at: string | null
  last_error: string | null
  history_from: string | null
}

export async function loadSpendRow(db: SupabaseClient, accountId: string): Promise<SettingsRow | null> {
  const { data } = await db
    .from('ad_spend_settings')
    .select('ad_account_id, own_access, account_name, currency, timezone, connected_at, last_synced_at, last_error, history_from')
    .eq('account_id', accountId)
    .maybeSingle()
  return (data as SettingsRow | null) ?? null
}

export function publicSettings(row: SettingsRow): SpendSettings {
  return {
    adAccountId: row.ad_account_id,
    accountName: row.account_name,
    currency: row.currency,
    timezone: row.timezone,
    hasOwnAccess: Boolean(row.own_access),
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
    connectedAt: row.connected_at,
    historyFrom: row.history_from,
  }
}

/** The access to call Meta with: the saved one, else the WhatsApp connection's. */
export async function spendBearer(db: SupabaseClient, accountId: string, own: string | null): Promise<string | null> {
  if (own) {
    try {
      return decrypt(own)
    } catch {
      return null
    }
  }
  const conn = await loadWaConnection(db, accountId).catch(() => null)
  return conn?.token ?? null
}

async function storeRows(db: SupabaseClient, accountId: string, rows: SpendRow[], currency: string | null): Promise<string | null> {
  const now = new Date().toISOString()
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({ ...r, account_id: accountId, currency, synced_at: now }))
    const { error } = await db.from('ad_spend_daily').upsert(chunk, { onConflict: 'account_id,ad_id,day' })
    if (error) return error.message
  }
  return null
}

const touch = (db: SupabaseClient, accountId: string, patch: Record<string, unknown>) =>
  db.from('ad_spend_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('account_id', accountId)

/**
 * Re-reads the last `days` days of spend from Meta and stores them.
 * Records the result (time or error) on the settings row.
 */
export async function syncSpend(
  db: SupabaseClient,
  accountId: string,
  days: number
): Promise<{ ok: true; rows: number } | { ok: false; error: string }> {
  const row = await loadSpendRow(db, accountId)
  if (!row) return { ok: false, error: 'not_connected' }
  const bearer = await spendBearer(db, accountId, row.own_access)
  if (!bearer) {
    const error = 'No Meta access to read ad spend. Connect WhatsApp, or save a separate access with ads_read.'
    await touch(db, accountId, { last_error: error })
    return { ok: false, error }
  }
  const since = dayIn(row.timezone, Math.max(1, Math.min(days, 90)) - 1)
  const until = dayIn(row.timezone, 0)
  const res = await fetchDailySpend(row.ad_account_id, bearer, since, until)
  if (!res.ok) {
    await touch(db, accountId, { last_error: res.error })
    return { ok: false, error: res.error }
  }
  const saveError = await storeRows(db, accountId, res.rows, row.currency)
  if (saveError) {
    await touch(db, accountId, { last_error: 'Could not save the spend. Try again.' })
    return { ok: false, error: saveError }
  }
  await touch(db, accountId, { last_synced_at: new Date().toISOString(), last_error: null })
  return { ok: true, rows: res.rows.length }
}

/**
 * Reads the whole history Meta still keeps (37 months), newest first, in
 * short ranges. Stops before `budgetMs` and remembers how far it got, so
 * the next call carries on. Returns done once the oldest range is in.
 */
export async function syncHistory(
  db: SupabaseClient,
  accountId: string,
  budgetMs = 45_000
): Promise<{ ok: true; done: boolean; oldest: string | null; rows: number } | { ok: false; error: string }> {
  const started = Date.now()
  const row = await loadSpendRow(db, accountId)
  if (!row) return { ok: false, error: 'not_connected' }
  const bearer = await spendBearer(db, accountId, row.own_access)
  if (!bearer) return { ok: false, error: 'No Meta access to read ad spend.' }
  const first = historyStart(row.timezone)
  // Carry on below what an earlier call already read.
  let until = dayIn(row.timezone, 0)
  if (row.history_from && row.history_from > first) {
    const d = new Date(`${row.history_from}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    until = d.toISOString().slice(0, 10)
  } else if (row.history_from) {
    return { ok: true, done: true, oldest: row.history_from, rows: 0 }
  }
  let rows = 0
  let oldest = row.history_from
  for (const range of historyChunks(first, until)) {
    if (Date.now() - started > budgetMs) return { ok: true, done: false, oldest, rows }
    const res = await fetchDailySpend(row.ad_account_id, bearer, range.since, range.until)
    if (!res.ok) {
      await touch(db, accountId, { last_error: res.error })
      return { ok: false, error: res.error }
    }
    const saveError = await storeRows(db, accountId, res.rows, row.currency)
    if (saveError) return { ok: false, error: saveError }
    rows += res.rows.length
    oldest = range.since
    await touch(db, accountId, { history_from: oldest, last_error: null })
  }
  await touch(db, accountId, { last_synced_at: new Date().toISOString() })
  return { ok: true, done: true, oldest, rows }
}
