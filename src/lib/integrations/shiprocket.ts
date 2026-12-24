import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt, encrypt } from '@/lib/whatsapp/encryption'

const BASE = 'https://apiv2.shiprocket.in/v1/external'
/** Shiprocket sessions last 10 days; renew a day early. */
const SESSION_MS = 9 * 24 * 60 * 60 * 1000

async function login(email: string, secret: string): Promise<{ session: string } | { error: string }> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: secret }),
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => null)) as { token?: string; message?: string } | null
  if (!res.ok || !json?.token) {
    return { error: res.status === 400 || res.status === 401 || res.status === 403 ? 'Shiprocket did not accept that API user email and password.' : (json?.message ?? `Shiprocket returned ${res.status}`).slice(0, 200) }
  }
  return { session: json.token }
}

/** Checks an API user before saving it. */
export async function checkShiprocketUser(email: string, secret: string): Promise<string | null> {
  const r = await login(email, secret)
  return 'error' in r ? r.error : null
}

export async function saveShiprocketUser(db: SupabaseClient, accountId: string, email: string, secret: string): Promise<string | null> {
  const r = await login(email, secret)
  if ('error' in r) return r.error
  const { error } = await db.from('shiprocket_accounts').upsert(
    {
      account_id: accountId,
      api_email: email,
      secret_enc: encrypt(secret),
      session_enc: encrypt(r.session),
      session_until: new Date(Date.now() + SESSION_MS).toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'account_id' },
  )
  return error ? error.message : null
}

async function session(db: SupabaseClient, accountId: string): Promise<string | null> {
  const { data } = await db
    .from('shiprocket_accounts')
    .select('api_email, secret_enc, session_enc, session_until')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data) return null
  if (data.session_enc && data.session_until && Date.parse(data.session_until) > Date.now()) {
    try {
      return decrypt(data.session_enc)
    } catch {
      // fall through to a fresh login
    }
  }
  const r = await login(data.api_email, decrypt(data.secret_enc))
  if ('error' in r) {
    await db.from('shiprocket_accounts').update({ last_error: r.error, updated_at: new Date().toISOString() }).eq('account_id', accountId)
    return null
  }
  await db
    .from('shiprocket_accounts')
    .update({ session_enc: encrypt(r.session), session_until: new Date(Date.now() + SESSION_MS).toISOString(), last_error: null })
    .eq('account_id', accountId)
  return r.session
}

/** The customer's phone for a Shiprocket order, or null. */
export async function shiprocketOrderPhone(db: SupabaseClient, accountId: string, shiprocketOrderId: string): Promise<string | null> {
  if (!/^\d{1,20}$/.test(shiprocketOrderId)) return null
  const s = await session(db, accountId)
  if (!s) return null
  const res = await fetch(`${BASE}/orders/show/${shiprocketOrderId}`, { headers: { Authorization: `Bearer ${s}` }, cache: 'no-store' })
  if (!res.ok) return null
  const json = (await res.json().catch(() => null)) as { data?: { customer_phone?: unknown; customer_alternate_phone?: unknown } } | null
  const phone = json?.data?.customer_phone ?? json?.data?.customer_alternate_phone
  return typeof phone === 'string' || typeof phone === 'number' ? String(phone) : null
}
