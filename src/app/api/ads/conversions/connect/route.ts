import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { findOrCreateDataset } from '@/lib/ads/conversions'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadWabaCredentials } from '@/lib/whatsapp/template-route-helpers'

/**
 * POST /api/ads/conversions/connect (admin) → { datasetId }
 *
 * Finds the Meta dataset of the workspace's WhatsApp Business Account,
 * creating it if there is none, and saves it. Doesn't turn sending on.
 */
export async function POST() {
  try {
    const { userId, accountId } = await requireRole('admin')
    const db = supabaseAdmin()
    const creds = await loadWabaCredentials(db, accountId)
    if (!creds.ok) return creds.response

    const result = await findOrCreateDataset(creds.wabaId, creds.accessToken)
    if ('error' in result) {
      await db
        .from('ad_conversion_settings')
        .upsert({ account_id: accountId, last_error: result.error, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'account_id' })
      return NextResponse.json({ error: result.error }, { status: 502 })
    }

    const { error } = await db
      .from('ad_conversion_settings')
      .upsert(
        { account_id: accountId, dataset_id: result.datasetId, last_error: null, updated_by: userId, updated_at: new Date().toISOString() },
        { onConflict: 'account_id' },
      )
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ datasetId: result.datasetId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
