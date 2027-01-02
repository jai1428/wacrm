import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { MAX_IMPORT_ROWS } from '@/lib/catalog/products'
import { importProducts } from '@/lib/catalog/server'

export const maxDuration = 60

/** POST /api/products/import — { rows } from a spreadsheet; rows with a known code update that product. Owners and admins. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { rows?: unknown }
    const rows = Array.isArray(body.rows) ? body.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : []
    if (!rows.length) return NextResponse.json({ error: 'The file has no products.' }, { status: 400 })
    if (rows.length > MAX_IMPORT_ROWS) return NextResponse.json({ error: `Import up to ${MAX_IMPORT_ROWS} products at a time.` }, { status: 400 })
    const result = await importProducts(ctx.supabase, { accountId: ctx.accountId, userId: ctx.userId, rows })
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
