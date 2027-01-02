import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { emailConfigured } from '@/lib/email/send'

/** GET /api/reports/digests/setup — which digest channels can send here. */
export async function GET() {
  try {
    await requireRole('admin')
    return NextResponse.json({ email: emailConfigured() })
  } catch (err) {
    return toErrorResponse(err)
  }
}
