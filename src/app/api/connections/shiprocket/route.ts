import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { saveShiprocketUser } from '@/lib/integrations/shiprocket'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * POST /api/connections/shiprocket { email, access } (admin)
 *
 * Saves a Shiprocket API user (Shiprocket → Settings → API → Configure)
 * after checking it with Shiprocket. It's stored encrypted and only used
 * by the server to look up the phone number of an order.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; access?: unknown }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const access = typeof body.access === 'string' ? body.access : ''
    if (!EMAIL.test(email) || access.length < 4) {
      return NextResponse.json({ error: 'Enter the API user email and password from Shiprocket.' }, { status: 400 })
    }
    const problem = await saveShiprocketUser(supabaseAdmin(), accountId, email, access)
    if (problem) return NextResponse.json({ error: problem }, { status: 502 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/connections/shiprocket (admin): forget the API user. */
export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    const { error } = await supabaseAdmin().from('shiprocket_accounts').delete().eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
