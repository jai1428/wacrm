// /api/lead-ads — Meta Lead Ads for the workspace's connected Page (roadmap #72).
//   GET   { page, forms, recent }                 admins
//   POST  { action: 'connect' | 'sync' }           admins
//         connect: subscribe the Page to lead forms, then read its forms
//         sync:    read the Page's forms again

import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { explainLeadAdsError } from '@/lib/lead-ads/api'
import { syncForms, type FormRow } from '@/lib/lead-ads/server'
import { subscribePage } from '@/lib/messenger/api'
import { loadPageForWorkspace } from '@/lib/messenger/server'
import { checkRateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function publicForm(f: FormRow) {
  return {
    id: f.id,
    formId: f.form_id,
    name: f.name,
    status: f.status,
    questions: f.questions ?? [],
    enabled: f.enabled,
    tagNames: f.tag_names ?? [],
    fieldMap: f.field_map ?? {},
    template: f.template ?? null,
    leadsReceived: f.leads_received ?? 0,
    lastLeadAt: f.last_lead_at,
    importedAt: f.imported_at,
  }
}

async function state(accountId: string) {
  const db = supabaseAdmin()
  const { data: page } = await db
    .from('messenger_pages')
    .select('page_id, name, status, leadgen_at, leadgen_error, last_webhook_at')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!page) return { page: null, forms: [], recent: [] }
  const [{ data: forms }, { data: recent }] = await Promise.all([
    db
      .from('lead_ad_forms')
      .select('id, account_id, page_id, form_id, name, status, questions, enabled, tag_names, field_map, template, leads_received, last_lead_at, last_polled_at, imported_at')
      .eq('account_id', accountId)
      .eq('page_id', page.page_id)
      .order('last_lead_at', { ascending: false, nullsFirst: false }),
    db
      .from('lead_ad_leads')
      .select('id, form_id, name, phone, campaign_name, ad_name, platform, status, message, via, lead_time, contact_id')
      .eq('account_id', accountId)
      .order('lead_time', { ascending: false })
      .limit(25),
  ])
  return {
    page: {
      pageId: page.page_id as string,
      name: (page.name as string | null) ?? null,
      connected: page.status === 'connected',
      leadgenAt: (page.leadgen_at as string | null) ?? null,
      leadgenError: (page.leadgen_error as string | null) ?? null,
      lastWebhookAt: (page.last_webhook_at as string | null) ?? null,
    },
    forms: ((forms ?? []) as FormRow[]).map(publicForm),
    recent: recent ?? [],
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    return NextResponse.json(await state(ctx.accountId))
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    if (!checkRateLimit(`lead-ads:${ctx.accountId}`, { limit: 10, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
    }
    const body = (await request.json().catch(() => ({}))) as { action?: unknown }
    const action = body.action === 'connect' ? 'connect' : body.action === 'sync' ? 'sync' : null
    if (!action) return NextResponse.json({ error: 'bad_action' }, { status: 400 })

    const db = supabaseAdmin()
    const page = await loadPageForWorkspace(db, ctx.accountId)
    if (!page || page.status !== 'connected') return NextResponse.json({ error: 'no_page' }, { status: 409 })

    if (action === 'connect') {
      let leadgenError: string | null = null
      try {
        const sub = await subscribePage(page.token, page.page_id)
        if (!sub.leadgen) leadgenError = explainLeadAdsError({ message: sub.leadgenError ?? 'permission' })
      } catch (err) {
        leadgenError = explainLeadAdsError(err)
      }
      await db
        .from('messenger_pages')
        .update({ leadgen_at: leadgenError ? null : new Date().toISOString(), leadgen_error: leadgenError })
        .eq('account_id', ctx.accountId)
      if (!leadgenError) {
        await db.from('activity_log').insert({
          account_id: ctx.accountId,
          actor_user_id: ctx.userId,
          action: 'connected',
          entity_type: 'lead_ads',
          entity_label: page.name ?? page.page_id,
          details: {},
        })
      }
    }

    let formsError: string | null = null
    try {
      await syncForms(db, page)
    } catch (err) {
      formsError = explainLeadAdsError(err)
    }
    return NextResponse.json({ ...(await state(ctx.accountId)), formsError })
  } catch (err) {
    return toErrorResponse(err)
  }
}
