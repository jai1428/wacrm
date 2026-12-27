// Facebook Messenger channel (phase 2): after a customer's Messenger
// message is stored, run Flows, automations and the AI agent the same
// way as for Instagram. Each can be switched off in Settings → Messenger.

import type { SupabaseClient } from '@supabase/supabase-js'

import { dispatchInboundToFlows } from '@/lib/flows/engine'
import { resumeAwaitingReply, runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { instagramTriggers } from '@/lib/instagram/inbound'
import type { MessengerInbound, MessengerPageRow } from './server'

export async function dispatchMessengerInbound(db: SupabaseClient, page: MessengerPageRow, m: MessengerInbound): Promise<void> {
  let contentConsumed = false

  if (page.automations) {
    const flow = await dispatchInboundToFlows({
      accountId: page.account_id,
      userId: page.ownerUserId,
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
      : await resumeAwaitingReply({ accountId: page.account_id, contactId: m.contactId, context })
    contentConsumed = flow.consumed || parked

    const { error: stopError } = await db.rpc('cancel_sequences_on_reply', {
      p_account_id: page.account_id,
      p_contact_id: m.contactId,
    })
    if (stopError) console.error('[messenger] stop-on-reply failed:', stopError.message)

    // Same triggers as Instagram: new contact, first message, any message, keyword, button tap.
    for (const triggerType of instagramTriggers(m, contentConsumed)) {
      await runAutomationsForTrigger({
        accountId: page.account_id,
        triggerType,
        contactId: m.contactId,
        context,
      }).catch((err) => console.error('[messenger] automation dispatch failed:', err))
    }
  }

  if (page.aiReplies && !contentConsumed && !m.replyId && m.text.trim()) {
    await dispatchInboundToAiReply({
      accountId: page.account_id,
      conversationId: m.conversationId,
      contactId: m.contactId,
      configOwnerUserId: page.ownerUserId,
      inboundMessageId: m.mid,
    })
  }
}
