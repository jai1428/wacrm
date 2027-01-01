import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { isAiFeature } from '@/lib/ai/controls'
import { csvField } from '@/lib/ai/usage-report'
import { fetchPagesUpTo } from '@/lib/supabase/paged-query'

const PAGE = 50
const MAX_EXPORT = 50_000
const COLUMNS =
  'id, created_at, mode, status, error, user_id, channel, conversation_id, provider, model, prompt_tokens, completion_tokens, total_tokens, wallet_tokens, billed_to_wallet, details'

interface LogRow {
  id: string
  created_at: string
  mode: string
  status: string
  error: string | null
  user_id: string | null
  channel: string | null
  conversation_id: string | null
  provider: string | null
  model: string | null
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  wallet_tokens: number
  billed_to_wallet: boolean
  details: Record<string, unknown> | null
}

function isoOrNull(v: string | null): string | null {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * GET /api/ai/usage/log (owners and admins) — the workspace's AI log, one
 * row per AI use, newest first. Filters: from, to (ISO), feature, user
 * ('auto' for automatic uses), status. ?page=0.. for the screen;
 * ?format=csv downloads up to 50,000 rows for the filters. Roadmap #80.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const url = new URL(request.url)
    const from = isoOrNull(url.searchParams.get('from'))
    const to = isoOrNull(url.searchParams.get('to'))
    const feature = url.searchParams.get('feature')
    const user = url.searchParams.get('user')
    const status = url.searchParams.get('status')
    const csv = url.searchParams.get('format') === 'csv'
    const page = Math.max(0, Math.floor(Number(url.searchParams.get('page')) || 0))

    const query = (start: number, end: number) => {
      let q = supabase.from('ai_usage_log').select(COLUMNS).eq('account_id', accountId)
      if (from) q = q.gte('created_at', from)
      if (to) q = q.lt('created_at', to)
      if (isAiFeature(feature)) q = q.eq('mode', feature)
      if (user === 'auto') q = q.is('user_id', null)
      else if (user && /^[0-9a-f-]{36}$/i.test(user)) q = q.eq('user_id', user)
      if (status === 'ok' || status === 'failed' || status === 'blocked') q = q.eq('status', status)
      return q.order('created_at', { ascending: false }).order('id', { ascending: false }).range(start, end)
    }

    const rows = csv
      ? await fetchPagesUpTo<LogRow>((a, b) => query(a, b), MAX_EXPORT)
      : (((await query(page * PAGE, page * PAGE + PAGE)).data ?? []) as LogRow[])

    const ids = [...new Set(rows.map((r) => r.user_id).filter((id): id is string => Boolean(id)))]
    const names: Record<string, string> = {}
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabaseAdmin().from('profiles').select('user_id, full_name, email').in('user_id', ids.slice(i, i + 100))
      for (const p of (data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]) {
        names[p.user_id] = p.full_name?.trim() || p.email || 'Teammate'
      }
    }
    const nameOf = (id: string | null) => (id ? (names[id] ?? 'Former teammate') : null)

    if (csv) {
      // Exports are recorded like the other workspace exports.
      await supabaseAdmin().from('activity_log').insert({
        account_id: accountId,
        actor_user_id: userId,
        action: 'exported',
        entity_type: 'ai_usage',
        entity_id: null,
        entity_label: 'AI usage log',
        details: { rows: rows.length, from, to, feature, status },
      })
      const header = ['Time (UTC)', 'AI tool', 'Result', 'Person', 'Channel', 'Chat ID', 'Provider', 'Model', 'Input tokens', 'Output tokens', 'Total tokens', 'Charged to AI wallet (tokens)', 'Error', 'Log ID']
      const lines = rows.map((r) =>
        [
          r.created_at,
          r.mode,
          r.status,
          nameOf(r.user_id) ?? 'Automatic',
          r.channel,
          r.conversation_id,
          r.provider,
          r.model,
          r.prompt_tokens,
          r.completion_tokens,
          r.total_tokens,
          r.wallet_tokens,
          r.error,
          r.id,
        ]
          .map(csvField)
          .join(','),
      )
      return new NextResponse([header.join(','), ...lines].join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="ai-usage-log-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      })
    }

    return NextResponse.json({
      rows: rows.slice(0, PAGE).map((r) => ({ ...r, person: nameOf(r.user_id) })),
      hasMore: rows.length > PAGE,
      page,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
