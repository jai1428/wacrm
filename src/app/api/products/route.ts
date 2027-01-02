import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { PRODUCT_COLUMNS, checkProduct, parseProduct } from '@/lib/catalog/products'
import { workspaceCurrency } from '@/lib/catalog/server'

/** POST /api/products — add a product. Owners and admins. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const checked = checkProduct(body, { currency: await workspaceCurrency(ctx.supabase, ctx.accountId) })
    if (!checked.ok) return NextResponse.json({ error: 'invalid', errors: checked.errors }, { status: 400 })
    const { data, error } = await ctx.supabase
      .from('products')
      .insert({ ...checked.row, account_id: ctx.accountId, source: 'manual', created_by: ctx.userId, updated_by: ctx.userId })
      .select(PRODUCT_COLUMNS)
      .single()
    if (error) {
      const duplicate = error.code === '23505'
      return NextResponse.json({ error: duplicate ? 'duplicate_sku' : error.message, errors: duplicate ? { sku: 'duplicate' } : undefined }, { status: duplicate ? 409 : 500 })
    }
    return NextResponse.json({ product: parseProduct(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
