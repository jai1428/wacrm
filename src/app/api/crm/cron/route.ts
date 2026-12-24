import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { syncWorkspace, type CrmConnectionRow } from '@/lib/crm/sync'

export const maxDuration = 60

const BUDGET_MS = 45_000

/**
 * CRM sync (roadmap #30): pushes changed contacts and new chat notes for
 * every connected workspace, least recently synced first. Run every 10
 * minutes by the Supabase scheduler (migration 094).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db
    .from('crm_connections')
    .select('account_id, provider, settings, cred_enc, session_enc, session_until, sync_contacts, log_messages, contacts_cursor, messages_cursor, synced_count, notes_count')
    .or('sync_contacts.eq.true,log_messages.eq.true')
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(50)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let workspaces = 0
  let contacts = 0
  let notes = 0
  for (const row of (data ?? []) as CrmConnectionRow[]) {
    const left = BUDGET_MS - (Date.now() - started)
    if (left < 5_000) break
    // Share the time fairly: no workspace gets more than 20 seconds.
    const r = await syncWorkspace(db, row, Date.now() + Math.min(left - 3_000, 20_000))
    workspaces++
    contacts += r.contacts
    notes += r.notes
    await db
      .from('crm_connections')
      .update({
        synced_count: row.synced_count + r.contacts,
        notes_count: row.notes_count + r.notes,
        last_sync_at: new Date().toISOString(),
        last_error: r.error,
      })
      .eq('account_id', row.account_id)
  }
  return NextResponse.json({ workspaces, contacts, notes })
}
