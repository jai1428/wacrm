// /api/partner/clients/[id]/setup-link — a fresh set-password link for
// the owner of a client workspace the partner set up (roadmap #37).
// Only until the owner has signed in once: after that the workspace is
// theirs, and a partner must never be able to get into it.

import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getBaseUrl } from '@/lib/http/base-url'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { setupLinkUrl } from '@/lib/partners/input'
import { partnerErrorResponse, requireClient, requirePartner } from '@/lib/partners/server'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const p = await requirePartner()
    const limit = checkRateLimit(`partner:setup-link:${p.partner.account_id}`, { limit: 20, windowMs: 60 * 60_000 })
    if (!limit.success) return rateLimitResponse(limit)
    const client = await requireClient(p, id, { active: true })
    if (client.origin !== 'created') return NextResponse.json({ error: 'not_created_by_you' }, { status: 409 })

    const { data: owner } = await p.db.auth.admin.getUserById(client.ownerUserId)
    if (!owner?.user?.email) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (owner.user.last_sign_in_at) return NextResponse.json({ error: 'owner_active' }, { status: 409 })

    const base = getBaseUrl(request, 'POST /api/partner/clients/setup-link')
    const redirectTo = `${base}/auth/callback?next=/reset-password`
    let type: 'invite' | 'recovery' = 'invite'
    let res = await p.db.auth.admin.generateLink({ type: 'invite', email: owner.user.email, options: { redirectTo } })
    if (res.error || !res.data.properties?.hashed_token) {
      type = 'recovery'
      res = await p.db.auth.admin.generateLink({ type: 'recovery', email: owner.user.email, options: { redirectTo } })
    }
    const hashed = res.data?.properties?.hashed_token
    if (res.error || !hashed) {
      console.error('[api/partner/setup-link] failed:', res.error?.message)
      return NextResponse.json({ error: 'create_failed' }, { status: 500 })
    }
    return NextResponse.json({ setupLink: setupLinkUrl(base, hashed, type) })
  } catch (err) {
    return partnerErrorResponse(err, toErrorResponse)
  }
}
