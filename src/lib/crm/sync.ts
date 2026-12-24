import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt, encrypt } from '@/lib/whatsapp/encryption'

import {
  chatNote,
  CrmError,
  hubspotClient,
  leadsquaredClient,
  zohoAccess,
  zohoClient,
  type ChatLine,
  type CrmClient,
  type CrmProvider,
  type ZohoSettings,
} from './providers'

export interface CrmConnectionRow {
  account_id: string
  provider: CrmProvider
  settings: Record<string, unknown>
  cred_enc: string
  session_enc: string | null
  session_until: string | null
  sync_contacts: boolean
  log_messages: boolean
  contacts_cursor: string
  messages_cursor: string
  synced_count: number
  notes_count: number
}

/** Saved keys, by provider (JSON, encrypted as one value). */
export type CrmKeys =
  | { provider: 'hubspot'; access: string }
  | { provider: 'zoho'; client_id: string; client_key: string; refresh: string }
  | { provider: 'leadsquared'; access_key: string; secret_key: string }

export function sealKeys(keys: CrmKeys): string {
  return encrypt(JSON.stringify(keys))
}

function openKeys(row: CrmConnectionRow): CrmKeys {
  const k = JSON.parse(decrypt(row.cred_enc)) as CrmKeys
  if (k.provider !== row.provider) throw new CrmError('Saved keys do not match the CRM. Connect it again.', true)
  return k
}

/** Builds the client for a connection; Zoho access is cached for 55 minutes. */
export async function clientFor(db: SupabaseClient, row: CrmConnectionRow): Promise<CrmClient> {
  const keys = openKeys(row)
  if (keys.provider === 'hubspot') return hubspotClient(keys.access)
  if (keys.provider === 'leadsquared') return leadsquaredClient(String(row.settings.host ?? 'api.leadsquared.com'), keys.access_key, keys.secret_key)
  const settings = row.settings as unknown as ZohoSettings
  let access: string | null = null
  if (row.session_enc && row.session_until && Date.parse(row.session_until) > Date.now()) {
    try {
      access = decrypt(row.session_enc)
    } catch {
      access = null
    }
  }
  if (!access) {
    access = await zohoAccess(settings.region, keys.client_id, keys.client_key, keys.refresh)
    await db
      .from('crm_connections')
      .update({ session_enc: encrypt(access), session_until: new Date(Date.now() + 55 * 60_000).toISOString() })
      .eq('account_id', row.account_id)
  }
  return zohoClient(settings, access)
}

const CONTACT_BATCH = 40
const CHAT_BATCH = 25
const LINES_PER_NOTE = 60

interface ContactRow {
  id: string
  name: string | null
  phone: string | null
  email: string | null
  updated_at: string
}

export interface SyncResult {
  contacts: number
  notes: number
  error: string | null
}

/**
 * One run for one workspace: push contacts changed since the cursor, then
 * log new chat messages as one note per contact. Cursors only move past
 * what was done, so a failure is retried next run.
 */
export async function syncWorkspace(db: SupabaseClient, row: CrmConnectionRow, deadline: number): Promise<SyncResult> {
  let contacts = 0
  let notes = 0
  let client: CrmClient
  try {
    client = await clientFor(db, row)
  } catch (e) {
    return { contacts, notes, error: e instanceof Error ? e.message : 'Could not connect to the CRM.' }
  }

  const linkOf = async (contactId: string) => {
    const { data } = await db.from('crm_links').select('remote_id, provider, messages_until').eq('contact_id', contactId).maybeSingle()
    return data && data.provider === row.provider ? (data as { remote_id: string; messages_until: string | null }) : null
  }
  const push = async (c: ContactRow): Promise<string | null> => {
    const digits = (c.phone ?? '').replace(/\D/g, '')
    if (digits.length < 8) return null
    const link = await linkOf(c.id)
    const remoteId = await client.upsert({ phone: `+${digits}`, name: c.name ?? '', email: c.email ?? '' }, link?.remote_id)
    await db
      .from('crm_links')
      .upsert(
        { contact_id: c.id, account_id: row.account_id, provider: row.provider, remote_id: remoteId, synced_at: new Date().toISOString(), ...(link ? {} : { messages_until: null }) },
        { onConflict: 'contact_id' },
      )
    return remoteId
  }

  try {
    // 1. Contacts changed since the cursor.
    if (row.sync_contacts) {
      const { data } = await db
        .from('contacts')
        .select('id, name, phone, email, updated_at')
        .eq('account_id', row.account_id)
        .gt('updated_at', row.contacts_cursor)
        .order('updated_at')
        .limit(CONTACT_BATCH)
      let cursor = row.contacts_cursor
      for (const c of (data ?? []) as ContactRow[]) {
        if (Date.now() > deadline) break
        await push(c)
        contacts++
        cursor = c.updated_at
      }
      if (cursor !== row.contacts_cursor) {
        await db.from('crm_connections').update({ contacts_cursor: cursor }).eq('account_id', row.account_id)
      }
    }

    // 2. Chats with new messages since the cursor: one note per contact.
    if (row.log_messages && Date.now() < deadline) {
      const runStart = new Date().toISOString()
      const { data: convs } = await db
        .from('conversations')
        .select('id, contact_id, last_message_at')
        .eq('account_id', row.account_id)
        .gt('last_message_at', row.messages_cursor)
        .lte('last_message_at', runStart)
        .order('last_message_at')
        .limit(CHAT_BATCH)
      let cursor = row.messages_cursor
      for (const conv of (convs ?? []) as { id: string; contact_id: string; last_message_at: string }[]) {
        if (Date.now() > deadline) break
        let link = await linkOf(conv.contact_id)
        if (!link) {
          const { data: c } = await db.from('contacts').select('id, name, phone, email, updated_at').eq('id', conv.contact_id).maybeSingle()
          const id = c ? await push(c as ContactRow) : null
          if (!id) {
            cursor = conv.last_message_at
            continue
          }
          link = { remote_id: id, messages_until: null }
        }
        // Only messages since connecting (or since the last note).
        const since = link.messages_until && link.messages_until > row.messages_cursor ? link.messages_until : row.messages_cursor
        const { data: msgs } = await db
          .from('messages')
          .select('sender_type, content_type, content_text, template_name, created_at')
          .eq('conversation_id', conv.id)
          .gt('created_at', since)
          .lte('created_at', runStart)
          .order('created_at')
          .limit(LINES_PER_NOTE)
        const lines: ChatLine[] = ((msgs ?? []) as { sender_type: ChatLine['from']; content_type: string; content_text: string | null; template_name: string | null; created_at: string }[]).map(
          (m) => ({ at: m.created_at, from: m.sender_type, type: m.content_type, text: m.content_text, template: m.template_name }),
        )
        if (lines.length) {
          await client.addNote(link.remote_id, chatNote(lines))
          notes++
          await db.from('crm_links').update({ messages_until: lines[lines.length - 1].at }).eq('contact_id', conv.contact_id)
        }
        // A long chat continues next run from where this note ended.
        if (lines.length === LINES_PER_NOTE) break
        cursor = conv.last_message_at
      }
      if (cursor !== row.messages_cursor) {
        await db.from('crm_connections').update({ messages_cursor: cursor }).eq('account_id', row.account_id)
      }
    }
    return { contacts, notes, error: null }
  } catch (e) {
    return { contacts, notes, error: e instanceof Error ? e.message.slice(0, 500) : 'Sync failed.' }
  }
}
