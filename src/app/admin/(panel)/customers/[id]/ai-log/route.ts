import { NextResponse } from 'next/server'

import { audit, requireAdmin } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { csvField } from '@/lib/ai/usage-report'
import { fetchPagesUpTo } from '@/lib/supabase/paged-query'

const MAX_ROWS = 100_000

/**
 * GET /admin/customers/:id/ai-log — a workspace's full AI log as CSV, for
 * the platform admin (roadmap #80), e.g. to settle a question about a
 * charge. Newest first, up to 100,000 rows. Recorded in the admin audit log.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin('view')
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const db = supabaseAdmin()
  const rows = await fetchPagesUpTo<Record<string, unknown>>(
    (from, to) =>
      db
        .from('ai_usage_log')
        .select('id, created_at, mode, status, error, user_id, channel, conversation_id, provider, model, prompt_tokens, completion_tokens, total_tokens, wallet_tokens, billed_to_wallet')
        .eq('account_id', id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    MAX_ROWS,
  )
  await audit(session, 'downloaded AI log', id, { rows: rows.length })
  const cols = ['created_at', 'mode', 'status', 'error', 'user_id', 'channel', 'conversation_id', 'provider', 'model', 'prompt_tokens', 'completion_tokens', 'total_tokens', 'wallet_tokens', 'billed_to_wallet', 'id']
  const body = [cols.join(','), ...rows.map((r) => cols.map((c) => csvField(r[c])).join(','))].join('\n')
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ai-log-${id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}
