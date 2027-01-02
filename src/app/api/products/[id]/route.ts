import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { PRODUCT_COLUMNS, checkProduct, parseProduct } from '@/lib/catalog/products'
import { workspaceCurrency } from '@/lib/catalog/server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** PATCH /api/products/:id — save the whole product. Owners and admins. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const checked = checkProduct(body, { currency: await workspaceCurrency(ctx.supabase, ctx.accountId) })
    if (!checked.ok) return NextResponse.json({ error: 'invalid', errors: checked.errors }, { status: 400 })
    const { data, error } = await ctx.supabase
      .from('products')
      .update({ ...checked.row, updated_by: ctx.userId })
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(PRODUCT_COLUMNS)
      .maybeSingle()
    if (error) {
      const duplicate = error.code === '23505'
      return NextResponse.json({ error: duplicate ? 'duplicate_sku' : error.message, errors: duplicate ? { sku: 'duplicate' } : undefined }, { status: duplicate ? 409 : 500 })
    }
    if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
    return NextResponse.json({ product: parseProduct(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/products/:id. Owners and admins. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const { error, count } = await ctx.supabase.from('products').delete({ count: 'exact' }).eq('id', id).eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!count) return NextResponse.json({ error: 'not found' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
