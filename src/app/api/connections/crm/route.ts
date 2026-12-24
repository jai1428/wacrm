import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { hubspotClient, leadsquaredClient, ZOHO_REGIONS, zohoAccess, zohoClient, zohoExchange, type CrmProvider } from '@/lib/crm/providers'
import { sealKeys, type CrmKeys } from '@/lib/crm/sync'

const LSQ_HOST = /^api[a-z0-9-]*\.leadsquared\.com$/i

function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * POST /api/connections/crm (admin): connect HubSpot, Zoho CRM or
 * LeadSquared. Keys are checked with the CRM first, then stored
 * encrypted; only the server reads them. Replaces any earlier CRM.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const provider = str(b.provider) as CrmProvider
    let keys: CrmKeys
    let settings: Record<string, unknown> = {}
    let problem: string | null = null

    if (provider === 'hubspot') {
      const access = str(b.access, 300)
      if (access.length < 10) return NextResponse.json({ error: 'Paste the access key of your HubSpot private app.' }, { status: 400 })
      problem = await hubspotClient(access).check()
      keys = { provider, access }
    } else if (provider === 'leadsquared') {
      const host = str(b.host, 100).replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() || 'api.leadsquared.com'
      const accessKey = str(b.access_key, 200)
      const secretKey = str(b.secret_key, 200)
      if (!LSQ_HOST.test(host)) return NextResponse.json({ error: 'The API host looks like api-in21.leadsquared.com (Settings → API and Webhooks).' }, { status: 400 })
      if (!accessKey || !secretKey) return NextResponse.json({ error: 'Paste the access key and secret key from LeadSquared.' }, { status: 400 })
      problem = await leadsquaredClient(host, accessKey, secretKey).check()
      keys = { provider, access_key: accessKey, secret_key: secretKey }
      settings = { host }
    } else if (provider === 'zoho') {
      const region = str(b.region, 10)
      const zohoModule = b.module === 'Contacts' ? 'Contacts' : 'Leads'
      const clientId = str(b.client_id, 200)
      const clientKey = str(b.client_key, 200)
      const code = str(b.code, 300)
      if (!ZOHO_REGIONS.some((r) => r.id === region)) return NextResponse.json({ error: 'Choose your Zoho data centre.' }, { status: 400 })
      if (!clientId || !clientKey || !code) return NextResponse.json({ error: 'Paste the client ID, client secret and grant code from the Zoho API console.' }, { status: 400 })
      const ex = await zohoExchange(region, clientId, clientKey, code)
      if ('error' in ex) return NextResponse.json({ error: ex.error }, { status: 502 })
      settings = { region, module: zohoModule, api_domain: ex.apiDomain }
      try {
        const access = await zohoAccess(region, clientId, clientKey, ex.refresh)
        problem = await zohoClient({ region, module: zohoModule, api_domain: ex.apiDomain }, access).check()
      } catch (e) {
        problem = e instanceof Error ? e.message : 'Zoho check failed.'
      }
      keys = { provider, client_id: clientId, client_key: clientKey, refresh: ex.refresh }
    } else {
      return NextResponse.json({ error: 'Choose HubSpot, Zoho CRM or LeadSquared.' }, { status: 400 })
    }
    if (problem) return NextResponse.json({ error: problem }, { status: 502 })

    const now = new Date().toISOString()
    const db = supabaseAdmin()
    const { error } = await db.from('crm_connections').upsert(
      {
        account_id: accountId,
        provider,
        settings,
        cred_enc: sealKeys(keys),
        session_enc: null,
        session_until: null,
        // Start from now: existing contacts sync only if asked.
        contacts_cursor: now,
        messages_cursor: now,
        synced_count: 0,
        notes_count: 0,
        last_error: null,
        last_sync_at: null,
        connected_at: now,
        updated_at: now,
      },
      { onConflict: 'account_id' },
    )
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // Links to another CRM's records are no longer valid.
    await db.from('crm_links').delete().eq('account_id', accountId).neq('provider', provider)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * PATCH /api/connections/crm (admin) { sync_contacts?, log_messages?, backfill? }
 * backfill: also send contacts that existed before connecting.
 */
export async function PATCH(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof b.sync_contacts === 'boolean') patch.sync_contacts = b.sync_contacts
    if (typeof b.log_messages === 'boolean') patch.log_messages = b.log_messages
    if (b.backfill === true) patch.contacts_cursor = '2000-01-01T00:00:00Z'
    const { data, error } = await supabaseAdmin().from('crm_connections').update(patch).eq('account_id', accountId).select('account_id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data?.length) return NextResponse.json({ error: 'No CRM is connected.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/connections/crm (admin): disconnect and forget the keys. */
export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    const db = supabaseAdmin()
    const { error } = await db.from('crm_connections').delete().eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await db.from('crm_links').delete().eq('account_id', accountId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
