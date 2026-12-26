// Instagram channel (roadmap #35, phase 2): after a customer's Instagram
// message is stored, run Flows, automations and the AI agent the same
// way the WhatsApp webhook does. Each can be switched off for Instagram
// in Settings → Instagram.

import type { SupabaseClient } from '@supabase/supabase-js'

import type { AutomationTriggerType } from '@/types'
import { dispatchInboundToFlows } from '@/lib/flows/engine'
import { resumeAwaitingReply, runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import type { IgAccountRow, IgInbound } from './server'

/** Which automation triggers a stored message fires. */
export function instagramTriggers(m: IgInbound, contentConsumed: boolean): AutomationTriggerType[] {
  const out: AutomationTriggerType[] = []
  if (m.firstInbound) out.push('first_inbound_message')
  if (m.contactCreated) out.unshift('new_contact_created')
  if (!contentConsumed) {
    out.push('new_message_received', 'keyword_match')
    if (m.replyId) out.push('interactive_reply')
  }
  return out
}

export async function dispatchInstagramInbound(db: SupabaseClient, ig: IgAccountRow, m: IgInbound): Promise<void> {
  let contentConsumed = false

  if (ig.automations) {
    const flow = await dispatchInboundToFlows({
      accountId: ig.account_id,
      userId: ig.ownerUserId,
      contactId: m.contactId,
      conversationId: m.conversationId,
      message: m.replyId
        ? { kind: 'interactive_reply', reply_id: m.replyId, reply_title: m.text, meta_message_id: m.mid }
        : { kind: 'text', text: m.text, meta_message_id: m.mid },
      isFirstInboundMessage: m.firstInbound,
    })
    const context = {
      message_text: m.text,
      conversation_id: m.conversationId,
      interactive_reply_id: m.replyId ?? undefined,
    }
    const parked = flow.consumed
      ? false
      : await resumeAwaitingReply({ accountId: ig.account_id, contactId: m.contactId, context })
    contentConsumed = flow.consumed || parked

    const { error: stopError } = await db.rpc('cancel_sequences_on_reply', {
      p_account_id: ig.account_id,
      p_contact_id: m.contactId,
    })
    if (stopError) console.error('[instagram] stop-on-reply failed:', stopError.message)

    for (const triggerType of instagramTriggers(m, contentConsumed)) {
      await runAutomationsForTrigger({
        accountId: ig.account_id,
        triggerType,
        contactId: m.contactId,
        context,
      }).catch((err) => console.error('[instagram] automation dispatch failed:', err))
    }
  }

  if (ig.aiReplies && !contentConsumed && !m.replyId && m.text.trim()) {
    await dispatchInboundToAiReply({
      accountId: ig.account_id,
      conversationId: m.conversationId,
      contactId: m.contactId,
      configOwnerUserId: ig.ownerUserId,
      inboundMessageId: m.mid,
    })
  }
}
