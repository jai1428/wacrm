import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { pushKeys } from '@/lib/push/server'

/** GET /api/push/key (signed in): the public key browsers subscribe with. */
export async function GET() {
  try {
    await getCurrentAccount()
    const keys = await pushKeys(supabaseAdmin())
    return NextResponse.json({ publicKey: keys.publicKey })
  } catch (err) {
    return toErrorResponse(err)
  }
}
