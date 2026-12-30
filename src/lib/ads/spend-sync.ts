// Ad spend (roadmap #61): pull daily spend from Meta into ad_spend_daily.

import type { SupabaseClient } from '@supabase/supabase-js'

import { loadWaConnection } from '@/lib/calls/meta'
import { decrypt } from '@/lib/whatsapp/encryption'
import { fetchDailySpend } from './spend-api'
import { dayIn } from './spend'

export interface SpendSettings {
  adAccountId: string
  accountName: string | null
  currency: string | null
  timezone: string | null
  hasOwnAccess: boolean
  lastSyncedAt: string | null
  lastError: string | null
  connectedAt: string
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
}

export async function loadSpendRow(db: SupabaseClient, accountId: string): Promise<SettingsRow | null> {
  const { data } = await db
    .from('ad_spend_settings')
    .select('ad_account_id, own_access, account_name, currency, timezone, connected_at, last_synced_at, last_error')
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
  const finish = async (patch: Record<string, unknown>) =>
    db.from('ad_spend_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('account_id', accountId)
  if (!bearer) {
    const error = 'No Meta access to read ad spend. Connect WhatsApp, or save a separate access with ads_read.'
    await finish({ last_error: error })
    return { ok: false, error }
  }
  const since = dayIn(row.timezone, Math.max(1, Math.min(days, 90)) - 1)
  const until = dayIn(row.timezone, 0)
  const res = await fetchDailySpend(row.ad_account_id, bearer, since, until)
  if (!res.ok) {
    await finish({ last_error: res.error })
    return { ok: false, error: res.error }
  }
  const now = new Date().toISOString()
  for (let i = 0; i < res.rows.length; i += 500) {
    const chunk = res.rows.slice(i, i + 500).map((r) => ({ ...r, account_id: accountId, currency: row.currency, synced_at: now }))
    const { error } = await db.from('ad_spend_daily').upsert(chunk, { onConflict: 'account_id,ad_id,day' })
    if (error) {
      await finish({ last_error: 'Could not save the spend. Try again.' })
      return { ok: false, error: error.message }
    }
  }
  await finish({ last_synced_at: now, last_error: null })
  return { ok: true, rows: res.rows.length }
}
