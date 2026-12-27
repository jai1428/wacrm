// WhatsApp Calling (roadmap #33): store call events from the webhook.
// Browsers in the workspace follow whatsapp_calls through Realtime to
// ring, connect audio and close calls.

import type { SupabaseClient } from '@supabase/supabase-js'

import { findExistingContact } from '@/lib/contacts/dedupe'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'
import { endAiCall, maybeAnswerWithAi } from '@/lib/voice/agent'
import { endedStatus, parseCallsChange, type CallEvent } from './webhook'

interface WaAccount {
  accountId: string
  ownerUserId: string
}

async function accountForNumber(db: SupabaseClient, phoneNumberId: string | null): Promise<WaAccount | null> {
  if (!phoneNumberId) return null
  const { data } = await db
    .from('whatsapp_config')
    .select('account_id, user_id')
    .eq('phone_number_id', phoneNumberId)
    .limit(1)
  const row = data?.[0]
  if (!row) return null
  return { accountId: row.account_id as string, ownerUserId: row.user_id as string }
}

/** The caller's contact and conversation, created when new. */
export async function contactAndConversation(
  db: SupabaseClient,
  acct: WaAccount,
  number: string | null,
  name: string | null
): Promise<{ contactId: string | null; conversationId: string | null }> {
  const phone = normalizePhone(number ?? '')
  if (!phone) return { contactId: null, conversationId: null }
  let contactId = ((await findExistingContact(db, acct.accountId, phone))?.id as string | undefined) ?? null
  if (!contactId) {
    const { data, error } = await db
      .from('contacts')
      .insert({ account_id: acct.accountId, user_id: acct.ownerUserId, phone, name: name || phone })
      .select('id')
      .single()
    if (error) {
      contactId = ((await findExistingContact(db, acct.accountId, phone))?.id as string | undefined) ?? null
    } else {
      contactId = data.id as string
    }
  }
  if (!contactId) return { contactId: null, conversationId: null }
  const { data: conv } = await db
    .from('conversations')
    .select('id')
    .eq('account_id', acct.accountId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: true })
    .limit(1)
  let conversationId = (conv?.[0]?.id as string | undefined) ?? null
  if (!conversationId) {
    const { data: created } = await db
      .from('conversations')
      .insert({ account_id: acct.accountId, user_id: acct.ownerUserId, contact_id: contactId })
      .select('id')
      .single()
    conversationId = (created?.id as string | undefined) ?? null
  }
  return { contactId, conversationId }
}

async function applyEvent(db: SupabaseClient, acct: WaAccount, ev: CallEvent): Promise<void> {
  if (ev.kind === 'connect') {
    if (ev.direction === 'inbound') {
      const { contactId, conversationId } = await contactAndConversation(db, acct, ev.customerNumber, ev.customerName)
      const { error } = await db.from('whatsapp_calls').insert({
        account_id: acct.accountId,
        call_id: ev.callId,
        direction: 'inbound',
        status: 'ringing',
        contact_id: contactId,
        conversation_id: conversationId,
        customer_number: ev.customerNumber,
        customer_name: ev.customerName,
        offer_sdp: ev.sdp,
        created_at: ev.at,
      })
      if (error && error.code !== '23505') console.error('[calls] inbound insert failed:', error.message)
      // Voice AI agent (roadmap #34A): answers now or after the wait.
      if (!error) await maybeAnswerWithAi(db, acct.accountId, ev.callId)
      return
    }
    // Our outgoing call: Meta's answer lets the agent's browser connect.
    await db
      .from('whatsapp_calls')
      .update({ answer_sdp: ev.sdp })
      .eq('call_id', ev.callId)
      .eq('account_id', acct.accountId)
    return
  }

  const { data: row } = await db
    .from('whatsapp_calls')
    .select('id, status, direction, ai_session_id')
    .eq('call_id', ev.callId)
    .eq('account_id', acct.accountId)
    .maybeSingle()
  if (!row) return

  if (ev.kind === 'status') {
    if (['completed', 'missed', 'rejected', 'failed'].includes(row.status as string)) return
    const status = ev.status === 'accepted' ? 'in_progress' : ev.status === 'rejected' ? 'rejected' : 'ringing'
    await db
      .from('whatsapp_calls')
      .update({ status, ...(status === 'in_progress' ? { started_at: ev.at } : {}) })
      .eq('id', row.id)
    return
  }

  if (row.ai_session_id) await endAiCall(db, acct.accountId, row.ai_session_id as string)
  const status = endedStatus(row.status as string, ev, row.direction as 'inbound' | 'outbound')
  await db
    .from('whatsapp_calls')
    .update({
      status,
      ended_at: ev.endedAt ?? ev.at,
      duration_sec: ev.durationSec,
      ...(ev.startedAt ? { started_at: ev.startedAt } : {}),
      error: ev.error,
      // SDP is only needed while the call connects.
      offer_sdp: null,
      answer_sdp: null,
    })
    .eq('id', row.id)
}

/** Handle the `calls` field of a WhatsApp webhook delivery. Never throws. */
export async function handleCallsWebhook(value: unknown, db: SupabaseClient): Promise<void> {
  const events = parseCallsChange(value)
  if (events.length === 0) return
  const cache = new Map<string, WaAccount | null>()
  for (const ev of events) {
    try {
      const key = ev.phoneNumberId ?? ''
      if (!cache.has(key)) cache.set(key, await accountForNumber(db, ev.phoneNumberId))
      const acct = cache.get(key)
      if (!acct) continue
      await applyEvent(db, acct, ev)
    } catch (err) {
      console.error('[calls] event failed:', err instanceof Error ? err.message : err)
    }
  }
}
