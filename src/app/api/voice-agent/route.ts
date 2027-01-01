// /api/voice-agent — Voice AI agent settings (roadmap #34A). Owners and
// admins. The OpenAI key is stored encrypted and never returned.
//
//   GET   { settings, hasKey, lastCalls }
//   PUT   { enabled, apiKey?, model, voice, answerMode, ringSeconds, greeting, instructions }
//         apiKey: string sets it, "" clears it, absent keeps it. A new key
//         (or model) is checked with OpenAI before it's saved.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { ownKeysAllowed } from '@/lib/ai/config'
import { OWN_KEYS_OFF_MESSAGE } from '@/lib/ai/controls'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { encrypt } from '@/lib/whatsapp/encryption'
import { MODELS, SETTINGS_COLUMNS, VOICES, toSettings } from '@/lib/voice/agent'

export const dynamic = 'force-dynamic'

async function checkKey(apiKey: string, model: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
    })
    if (res.ok) return null
    if (res.status === 401) return 'bad_key'
    if (res.status === 404) return 'no_model'
    return 'check_failed'
  } catch {
    return 'check_failed'
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const [{ data }, { data: calls }, allowed] = await Promise.all([
      db.from('voice_agent_settings').select(SETTINGS_COLUMNS).eq('account_id', ctx.accountId).maybeSingle(),
      db
        .from('whatsapp_calls')
        .select('id, customer_name, customer_number, status, duration_sec, ai_handled, ai_error, created_at')
        .eq('account_id', ctx.accountId)
        .or('ai_handled.eq.true,ai_error.not.is.null')
        .order('created_at', { ascending: false })
        .limit(5),
      ownKeysAllowed(db, ctx.accountId),
    ])
    const s = toSettings(data as never)
    return NextResponse.json({
      settings: s
        ? { enabled: s.enabled, model: s.model, voice: s.voice, answerMode: s.answerMode, ringSeconds: s.ringSeconds, greeting: s.greeting ?? '', instructions: s.instructions ?? '' }
        : null,
      hasKey: Boolean(s?.apiKey),
      // The voice agent runs on the workspace's own OpenAI key, which needs the platform's permission (#80).
      ownKeysAllowed: allowed,
      lastCalls: calls ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const model = MODELS.includes(b.model as never) ? (b.model as string) : MODELS[0]
    const voice = VOICES.includes(b.voice as never) ? (b.voice as string) : VOICES[0]
    const answerMode = b.answerMode === 'always' ? 'always' : 'unanswered'
    const ringSeconds = Math.min(40, Math.max(5, Math.round(Number(b.ringSeconds) || 20)))
    const greeting = typeof b.greeting === 'string' ? b.greeting.trim().slice(0, 300) : ''
    const instructions = typeof b.instructions === 'string' ? b.instructions.trim().slice(0, 4000) : ''
    const apiKey = typeof b.apiKey === 'string' ? b.apiKey.trim() : undefined
    if (apiKey && !/^sk-[A-Za-z0-9_-]{20,}$/.test(apiKey)) return NextResponse.json({ error: 'bad_key_format' }, { status: 400 })

    const db = supabaseAdmin()
    if ((apiKey || b.enabled === true) && !(await ownKeysAllowed(db, ctx.accountId))) {
      return NextResponse.json({ error: 'own_keys_off', message: OWN_KEYS_OFF_MESSAGE }, { status: 403 })
    }
    const { data: existing } = await db.from('voice_agent_settings').select(SETTINGS_COLUMNS).eq('account_id', ctx.accountId).maybeSingle()
    const current = toSettings(existing as never)
    const keyToUse = apiKey === undefined ? current?.apiKey ?? null : apiKey || null
    const enabled = b.enabled === true && Boolean(keyToUse)

    if (keyToUse && (apiKey || model !== current?.model)) {
      const problem = await checkKey(keyToUse, model)
      if (problem) return NextResponse.json({ error: problem }, { status: 400 })
    }

    const row: Record<string, unknown> = {
      account_id: ctx.accountId,
      enabled,
      model,
      voice,
      answer_mode: answerMode,
      ring_seconds: ringSeconds,
      greeting: greeting || null,
      instructions: instructions || null,
      updated_by: ctx.userId,
    }
    if (apiKey !== undefined) row.api_key = apiKey ? encrypt(apiKey) : null
    const { error } = await db.from('voice_agent_settings').upsert(row, { onConflict: 'account_id' })
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })

    if (current?.enabled !== enabled) {
      await db.from('activity_log').insert({
        account_id: ctx.accountId,
        actor_user_id: ctx.userId,
        action: enabled ? 'voice_agent_on' : 'voice_agent_off',
        entity_type: 'whatsapp',
        entity_label: 'Voice AI agent',
        details: {},
      })
    }
    return NextResponse.json({ ok: true, enabled, hasKey: Boolean(keyToUse) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
