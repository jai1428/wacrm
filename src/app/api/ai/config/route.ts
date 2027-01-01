import { NextResponse } from 'next/server'
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'
import { testLog, validateAiCredentials } from '@/lib/ai/validate'
import { EMBEDDING_MODEL, embedTexts } from '@/lib/ai/embeddings'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { logAiUsage } from '@/lib/ai/usage'
import { AiError, type AiProvider, type StoredAiProvider } from '@/lib/ai/types'
import { metawoxAiPlatform, ownKeysAllowed } from '@/lib/ai/config'
import { OWN_KEYS_OFF_MESSAGE } from '@/lib/ai/controls'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeOpenAiCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import { canReuseStoredAiKey } from '@/lib/ai/stored-key'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** The embeddings key check on save, logged like every AI use (#80). Never throws. */
function logEmbeddingTest(args: Omit<Parameters<typeof logAiUsage>[1], never>) {
  try {
    void logAiUsage(supabaseAdmin(), args)
  } catch {
    // No service role (tests): nothing to log to.
  }
}

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 })
}

/**
 * GET /api/ai/config
 *
 * Any member may read the config so the inbox/settings can reflect
 * whether AI is set up. The encrypted key is NEVER returned — only a
 * `has_key` flag; the settings form shows a masked placeholder.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const { data, error } = await supabase
      .from('ai_configs')
      // `api_key` is selected only to derive `has_key` — it is stripped
      // out below and never returned to the client.
      .select(
        'provider, model, base_url, system_prompt, is_active, auto_reply_enabled, auto_reply_max_per_conversation, handoff_agent_id, api_key, embeddings_api_key',
      )
      .eq('account_id', accountId)
      .maybeSingle()

    if (error) {
      console.error('[ai/config GET] fetch error:', error)
      return NextResponse.json(
        { error: t('ai.loadConfigFailed') },
        { status: 500 },
      )
    }

    const allowed = await ownKeysAllowed(supabase, accountId)
    if (!data) return NextResponse.json({ configured: false, own_keys_allowed: allowed })
    // The keys are selected only to derive the has_* flags; neither is
    // returned to the client.
    const { api_key, embeddings_api_key, ...safe } = data
    return NextResponse.json({
      configured: true,
      has_key: !!api_key,
      has_embeddings_key: !!embeddings_api_key,
      // Own keys need the platform admin's permission (#80).
      own_keys_allowed: allowed,
      ...safe,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/ai/config  (admin+)
 *
 * Upsert the account's AI config. Validates the key with the provider
 * before persisting (mirrors the WhatsApp config verifying with Meta
 * first), then stores the key AES-256-GCM-encrypted. When `api_key` is
 * omitted the existing stored key is reused (the form sends it only
 * when the user re-enters it).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`ai-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') return bad(t('common.invalidRequestBody'))

    const storedProvider = body.provider as StoredAiProvider
    if (
      storedProvider !== 'openai' &&
      storedProvider !== 'anthropic' &&
      storedProvider !== 'openai_compatible' &&
      storedProvider !== 'metawox'
    ) {
      return bad(t('ai.providerInvalid'))
    }
    // Metawox AI: no key, no model choice. Runs on the platform model and
    // is paid from the AI wallet.
    if (storedProvider === 'metawox') {
      if (!metawoxAiPlatform()) {
        return bad('Metawox AI is not switched on yet. Use your own key for now.')
      }
      return saveMetawoxAi(body, { supabase, accountId, userId })
    }
    const provider: AiProvider = storedProvider
    if (!(await ownKeysAllowed(supabase, accountId))) {
      return NextResponse.json({ error: OWN_KEYS_OFF_MESSAGE, code: 'own_keys_off' }, { status: 403 })
    }
    const model = typeof body.model === 'string' ? body.model.trim() : ''
    if (!model) return bad(t('ai.modelRequired'))

    const baseUrlProvided = 'base_url' in body
    const requestedBaseUrl = typeof body.base_url === 'string' ? body.base_url.trim() : ''

    const systemPrompt =
      typeof body.system_prompt === 'string' && body.system_prompt.trim()
        ? body.system_prompt.trim()
        : null
    const isActive = body.is_active === true
    const autoReplyEnabled = body.auto_reply_enabled === true

    let maxPer = Number(body.auto_reply_max_per_conversation)
    if (!Number.isFinite(maxPer)) maxPer = 3
    maxPer = Math.min(20, Math.max(1, Math.floor(maxPer)))

    // Handoff routing target for auto-reply. A non-empty string must be a
    // member of this account (else the conversation would be assigned to a
    // stranger); an empty string / null means "leave unassigned" (the
    // shared queue). Absent → left unchanged on update below.
    const rawHandoff =
      typeof body.handoff_agent_id === 'string' ? body.handoff_agent_id.trim() : ''
    const handoffProvided = 'handoff_agent_id' in body
    let handoffAgentId: string | null = null
    if (rawHandoff) {
      const { data: member } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('account_id', accountId)
        .eq('user_id', rawHandoff)
        .maybeSingle()
      if (!member) return bad(t('ai.handoffNotMember'))
      handoffAgentId = rawHandoff
    }

    const rawKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''

    // Embeddings key (optional, for semantic KB search): a non-empty
    // string sets/replaces it; an explicit null clears it; absent leaves
    // it unchanged. The form only sends it when the admin edits it.
    const rawEmbeddingsKey =
      typeof body.embeddings_api_key === 'string'
        ? body.embeddings_api_key.trim()
        : ''
    const clearEmbeddingsKey = body.embeddings_api_key === null

    // Reuse the stored key when the form didn't send a fresh one.
    const { data: existing } = await supabase
      .from('ai_configs')
      .select('id, provider, model, base_url, api_key')
      .eq('account_id', accountId)
      .maybeSingle()

    let apiKeyPlain: string
    let baseUrl: string | null = null
    if (provider === 'openai_compatible') {
      const candidate = baseUrlProvided
        ? requestedBaseUrl
        : existing?.provider === 'openai_compatible'
          ? (existing.base_url ?? '').trim()
          : ''
      if (!candidate) return bad(t('ai.baseUrlRequired'))
      try {
        normalizeOpenAiCompatibleBaseUrl(candidate)
      } catch (err) {
        return bad(err instanceof AiError ? err.message : t('ai.baseUrlInvalid'))
      }
      baseUrl = candidate
    }
    if (rawKey) {
      apiKeyPlain = rawKey
    } else if (existing?.api_key && canReuseStoredAiKey(existing, provider, baseUrl)) {
      try {
        apiKeyPlain = decrypt(existing.api_key)
      } catch {
        return bad(t('ai.storedKeyReenter'))
      }
    } else {
      return bad(t('ai.apiKeyRequired'))
    }

    // Only spend a provider round-trip when the credentials that affect
    // reachability actually changed. A save that just flips a toggle or
    // edits the system prompt on an existing, already-validated config
    // skips the call — no wasted token/latency on the account's key.
    const credentialsChanged =
      !existing ||
      rawKey !== '' ||
      provider !== existing.provider ||
      model !== existing.model ||
      baseUrl !== (existing.base_url ?? null)

    if (credentialsChanged) {
      try {
        await validateAiCredentials({
          billing: 'own_key',
          provider,
          model,
          apiKey: apiKeyPlain,
          baseUrl,
          systemPrompt,
          isActive,
          autoReplyEnabled,
          autoReplyMaxPerConversation: maxPer,
          handoffAgentId: null,
          embeddingsApiKey: null,
        }, testLog(accountId, userId, 'save'))
      } catch (err) {
        if (err instanceof AiError) {
          return NextResponse.json(
            { error: err.message, code: err.code },
            { status: 400 },
          )
        }
        console.error('[ai/config POST] validation error:', err)
        return bad(t('ai.validateWithProviderFailed'))
      }
    }

    // Validate a new embeddings key before storing (a cheap 1-input
    // embed), same "verify before save" discipline as the chat key.
    if (rawEmbeddingsKey) {
      try {
        await embedTexts(rawEmbeddingsKey, ['ping'], (tokens) => {
          void logEmbeddingTest({
            accountId,
            conversationId: null,
            mode: 'setup_check',
            provider: 'openai',
            model: EMBEDDING_MODEL,
            usage: { promptTokens: tokens, completionTokens: 0, totalTokens: tokens },
            userId,
            details: { action: 'save', embeddings: true },
          })
        })
      } catch (err) {
        void logEmbeddingTest({
          accountId,
          conversationId: null,
          mode: 'setup_check',
          provider: 'openai',
          model: EMBEDDING_MODEL,
          usage: null,
          userId,
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
          details: { action: 'save', embeddings: true },
        })
        if (err instanceof AiError) {
          return NextResponse.json(
            { error: t('ai.embeddingsKeyError', { message: err.message }), code: err.code },
            { status: 400 },
          )
        }
        console.error('[ai/config POST] embeddings validation error:', err)
        return bad(t('ai.validateEmbeddingsFailed'))
      }
    }

    const encryptedKey = rawKey ? encrypt(rawKey) : null
    const shared: Record<string, unknown> = {
      provider,
      model,
      base_url: baseUrl,
      system_prompt: systemPrompt,
      is_active: isActive,
      auto_reply_enabled: autoReplyEnabled,
      auto_reply_max_per_conversation: maxPer,
    }
    // Only touch the handoff target when the form actually sent the field,
    // so a partial save (e.g. flipping a toggle) doesn't wipe it.
    if (handoffProvided) shared.handoff_agent_id = handoffAgentId
    if (rawEmbeddingsKey) {
      shared.embeddings_api_key = encrypt(rawEmbeddingsKey)
    } else if (clearEmbeddingsKey) {
      shared.embeddings_api_key = null
    }

    if (existing) {
      const { error: upErr } = await supabase
        .from('ai_configs')
        .update(encryptedKey ? { ...shared, api_key: encryptedKey } : shared)
        .eq('account_id', accountId)
      if (upErr) {
        console.error('[ai/config POST] update error:', upErr)
        return NextResponse.json(
          { error: t('ai.saveConfigFailed') },
          { status: 500 },
        )
      }
    } else {
      const { error: insErr } = await supabase.from('ai_configs').insert({
        account_id: accountId,
        created_by: userId,
        api_key: encryptedKey, // guaranteed non-null: rawKey required when no existing row
        ...shared,
      })
      if (insErr) {
        console.error('[ai/config POST] insert error:', insErr)
        return NextResponse.json(
          { error: t('ai.saveConfigFailed') },
          { status: 500 },
        )
      }
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * DELETE /api/ai/config  (admin+)
 *
 * Removes the account's AI config (turns everything off and forgets the
 * key). Also used to recover from a corrupted encrypted key.
 */
export async function DELETE() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { error } = await supabase
      .from('ai_configs')
      .delete()
      .eq('account_id', accountId)
    if (error) {
      console.error('[ai/config DELETE] error:', error)
      return NextResponse.json(
        { error: t('ai.deleteConfigFailed') },
        { status: 500 },
      )
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * Save the "Metawox AI" choice. The behaviour settings (prompt,
 * switches, handoff) are kept as sent; the stored key is cleared because
 * Metawox AI never uses a customer key.
 */
async function saveMetawoxAi(
  body: Record<string, unknown>,
  ctx: { supabase: SupabaseClient; accountId: string; userId: string },
) {
  const { supabase, accountId, userId } = ctx
  const systemPrompt =
    typeof body.system_prompt === 'string' && body.system_prompt.trim()
      ? body.system_prompt.trim()
      : null
  let maxPer = Number(body.auto_reply_max_per_conversation)
  if (!Number.isFinite(maxPer)) maxPer = 3
  maxPer = Math.min(20, Math.max(1, Math.floor(maxPer)))

  const rawHandoff =
    typeof body.handoff_agent_id === 'string' ? body.handoff_agent_id.trim() : ''
  let handoffAgentId: string | null = null
  if (rawHandoff) {
    const { data: member } = await supabase
      .from('profiles')
      .select('user_id')
      .eq('account_id', accountId)
      .eq('user_id', rawHandoff)
      .maybeSingle()
    if (!member) return bad(t('ai.handoffNotMember'))
    handoffAgentId = rawHandoff
  }

  const row: Record<string, unknown> = {
    provider: 'metawox',
    model: 'metawox-ai',
    base_url: null,
    api_key: '',
    system_prompt: systemPrompt,
    is_active: body.is_active === true,
    auto_reply_enabled: body.auto_reply_enabled === true,
    auto_reply_max_per_conversation: maxPer,
  }
  if ('handoff_agent_id' in body) row.handoff_agent_id = handoffAgentId

  const { data: existing } = await supabase
    .from('ai_configs')
    .select('id')
    .eq('account_id', accountId)
    .maybeSingle()
  const { error } = existing
    ? await supabase.from('ai_configs').update(row).eq('account_id', accountId)
    : await supabase
        .from('ai_configs')
        .insert({ account_id: accountId, created_by: userId, ...row })
  if (error) {
    console.error('[ai/config POST] Metawox AI save error:', error)
    return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
  }
  return NextResponse.json({ success: true })
}
