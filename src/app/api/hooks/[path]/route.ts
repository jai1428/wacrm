import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { asMapping, parseBody } from '@/lib/integrations/inbound'
import { processHookRequest, type HookRow } from '@/lib/integrations/process'
import { storeHeaders } from '@/lib/integrations/store'
import { checkRateLimit } from '@/lib/rate-limit'

export const maxDuration = 30

const MAX_BYTES = 64 * 1024
/** Shopify orders with many items run past 64 KB. */
const STORE_MAX_BYTES = 512 * 1024
const PATH_ID = /^[0-9a-f]{64}$/

async function findHook(pathId: string): Promise<HookRow | null> {
  if (!PATH_ID.test(pathId)) return null
  const { data } = await supabaseAdmin()
    .from('inbound_hooks')
    .select('id, account_id, name, enabled, mapping, sample_payload, listening_until')
    .eq('path_id', pathId)
    .maybeSingle()
  return (data as HookRow | null) ?? null
}

/** GET: lets tools check the URL works. Never processes anything. */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string }> }) {
  const { path } = await params
  const hook = await findHook(path)
  if (!hook) return NextResponse.json({ ok: false, error: 'Unknown webhook' }, { status: 404 })
  return NextResponse.json({ ok: true, name: hook.name, enabled: hook.enabled })
}

/**
 * POST /api/hooks/:path — incoming webhook (roadmap #29). Accepts JSON
 * or a web form, up to 64 KB, 120 requests a minute per URL.
 */
export async function POST(request: Request, { params }: { params: Promise<{ path: string }> }) {
  const { path } = await params
  const hook = await findHook(path)
  if (!hook) return NextResponse.json({ ok: false, error: 'Unknown webhook' }, { status: 404 })

  const limit = checkRateLimit(`hook:${hook.id}`, { limit: 120, windowMs: 60_000 })
  if (!limit.success) return NextResponse.json({ ok: false, error: 'Too many requests, slow down.' }, { status: 429 })

  const isStore = !!asMapping(hook.mapping).store
  const text = await request.text()
  if (text.length > (isStore ? STORE_MAX_BYTES : MAX_BYTES)) {
    return NextResponse.json({ ok: false, error: `Body is larger than ${isStore ? '512' : '64'} KB.` }, { status: 413 })
  }
  const payload = parseBody(text, request.headers.get('content-type'))

  const db = supabaseAdmin()
  let result
  try {
    result = await processHookRequest(db, hook, payload, storeHeaders(request.headers))
  } catch (err) {
    result = { status: 'error' as const, message: (err instanceof Error ? err.message : 'Something went wrong.').slice(0, 500), contactId: null }
  }

  const now = new Date().toISOString()
  await db.from('inbound_hook_events').insert({
    account_id: hook.account_id,
    hook_id: hook.id,
    status: result.status,
    message: result.message,
    payload: text.length <= 16 * 1024 ? payload : { note: 'Body too large to keep' },
    contact_id: result.contactId,
  })
  const failed = result.status === 'error' || result.status === 'partial'
  const { data: counts } = await db.from('inbound_hooks').select('received_count, error_count').eq('id', hook.id).maybeSingle()
  await db
    .from('inbound_hooks')
    .update({
      received_count: (counts?.received_count ?? 0) + 1,
      error_count: (counts?.error_count ?? 0) + (failed ? 1 : 0),
      last_received_at: now,
      last_error: failed ? result.message : null,
    })
    .eq('id', hook.id)

  // Courier tools and stores want only 200 (Shopify drops webhooks that keep failing);
  // the outcome is in the body and the request log.
  const alwaysOk = isStore || !!asMapping(hook.mapping).shipping
  const status = alwaysOk ? 200 : result.status === 'error' ? 422 : result.status === 'off' ? 409 : 200
  return NextResponse.json({ ok: result.status !== 'error' && result.status !== 'off', status: result.status, message: result.message }, { status })
}
