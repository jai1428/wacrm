import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { buildConversationContext } from '@/lib/ai/context'
import { INSIGHT_SYSTEM_PROMPT, insightMessages, parseInsight } from '@/lib/ai/insights'
import { loadTaskAi, runAiTask, type TaskAi } from '@/lib/ai/tasks'
import { authorizeCron } from '@/lib/cron/auth'

export const maxDuration = 60

const BUDGET_MS = 45_000

interface Candidate {
  account_id: string
  conversation_id: string
  contact_id: string | null
  closed_at: string
}

/**
 * AI Insights (roadmap #18): intent, sentiment and a one-line summary for
 * chats closed in workspaces that turned Insights on. Run every 5 minutes
 * by the Supabase scheduler (migration 087).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db.rpc('ai_insight_candidates', { p_limit: 20 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const ai = new Map<string, TaskAi>()
  let written = 0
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
    try {
      const chat = await buildConversationContext(db, c.conversation_id, 60)
      if (chat.length === 0) {
        skipped++
        continue
      }
      const text = await runAiTask(db, {
        accountId: c.account_id,
        config: task.config,
        systemPrompt: INSIGHT_SYSTEM_PROMPT,
        messages: insightMessages(chat),
        mode: 'insight',
        conversationId: c.conversation_id,
      })
      // An unreadable answer still closes the item, so it isn't retried forever.
      const insight = parseInsight(text) ?? { intent: 'Other', sentiment: 'neutral', summary: null }
      const { error: insertError } = await db.from('conversation_insights').upsert(
        {
          account_id: c.account_id,
          conversation_id: c.conversation_id,
          contact_id: c.contact_id,
          closed_at: c.closed_at,
          ...insight,
        },
        { onConflict: 'conversation_id,closed_at', ignoreDuplicates: true },
      )
      if (insertError) console.error('[ai insights] save failed:', insertError)
      else written++
    } catch (err) {
      console.error('[ai insights] chat', c.conversation_id, 'failed:', err)
      // Stop this workspace for this run (provider down, key invalid, out of balance).
      ai.set(c.account_id, { ok: false, reason: 'no_ai' })
      skipped++
    }
  }
  return NextResponse.json({ written, skipped })
}
