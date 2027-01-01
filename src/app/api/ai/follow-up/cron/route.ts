import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { buildConversationContext } from '@/lib/ai/context'
import { cleanFollowUp, customerOptedOut, FOLLOW_UP_SYSTEM_PROMPT } from '@/lib/ai/follow-up'
import { loadTaskAi, runAiTask, type TaskAi } from '@/lib/ai/tasks'
import { authorizeCron } from '@/lib/cron/auth'
import { engineSendText } from '@/lib/flows/meta-send'

export const maxDuration = 60

const BUDGET_MS = 45_000

interface Candidate {
  account_id: string
  conversation_id: string
  contact_id: string
  last_customer_at: string
}

/**
 * AI follow-up (roadmap #22): one polite nudge to a lead who went quiet
 * after our reply, inside WhatsApp's 24-hour window and the workspace's
 * sending hours. Run every 10 minutes by the Supabase scheduler (087).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db.rpc('ai_follow_up_candidates', { p_limit: 20 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ai = new Map<string, TaskAi>()
  const owners = new Map<string, string | null>()
  let sent = 0
  let skipped = 0

  for (const c of (data ?? []) as Candidate[]) {
    if (Date.now() - started > BUDGET_MS) break
    let task = ai.get(c.account_id)
    if (!task) {
      task = await loadTaskAi(db, c.account_id).catch(() => ({ ok: false, reason: 'no_ai' }) as const)
      ai.set(c.account_id, task)
    }
    if (!task.ok) {
      skipped++
      continue
    }
    if (!owners.has(c.account_id)) {
      const { data: acct } = await db.from('accounts').select('owner_user_id').eq('id', c.account_id).maybeSingle()
      owners.set(c.account_id, (acct as { owner_user_id?: string } | null)?.owner_user_id ?? null)
    }
    const ownerId = owners.get(c.account_id)
    if (!ownerId) {
      skipped++
      continue
    }

    // Claim this quiet period first, so two runs can never both nudge.
    const { data: claimed } = await db
      .from('conversations')
      .update({ ai_follow_up_at: new Date().toISOString() })
      .eq('id', c.conversation_id)
      .or(`ai_follow_up_at.is.null,ai_follow_up_at.lt."${c.last_customer_at}"`)
      .select('id')
    if (!claimed || claimed.length === 0) {
      skipped++
      continue
    }

    try {
      const chat = await buildConversationContext(db, c.conversation_id, 30)
      if (chat.length === 0 || customerOptedOut(chat)) {
        skipped++
        continue
      }
      const raw = await runAiTask(db, {
        accountId: c.account_id,
        config: task.config,
        systemPrompt: FOLLOW_UP_SYSTEM_PROMPT,
        messages: chat,
        mode: 'follow_up',
        conversationId: c.conversation_id,
        // Say in the AI log whether the AI chose to skip or wrote a usable nudge.
        outcome: (answer) => ({
          follow_up: /^\s*skip\b/i.test(answer) ? 'ai_skipped' : cleanFollowUp(answer, chat) ? 'ready_to_send' : 'not_usable',
        }),
      })
      const text = cleanFollowUp(raw, chat)
      if (!text) {
        skipped++
        continue
      }
      await engineSendText({
        accountId: c.account_id,
        userId: ownerId,
        conversationId: c.conversation_id,
        contactId: c.contact_id,
        text,
        aiGenerated: true,
      })
      sent++
    } catch (err) {
      console.error('[ai follow-up] chat', c.conversation_id, 'failed:', err)
      ai.set(c.account_id, { ok: false, reason: 'no_ai' })
      skipped++
    }
  }
  return NextResponse.json({ sent, skipped })
}
