import type { SupabaseClient } from '@supabase/supabase-js'

import { MAX_IMPORT_ROWS, PRODUCT_COLUMNS, checkProduct, parseProduct, type Product, type ProductError, type ProductRow } from './products'

export async function workspaceCurrency(db: SupabaseClient, accountId: string): Promise<string> {
  const { data } = await db.from('accounts').select('default_currency').eq('id', accountId).maybeSingle()
  return (data?.default_currency as string | undefined) || 'INR'
}

export interface ImportResult {
  created: number
  updated: number
  failed: { row: number; errors: Partial<Record<keyof ProductRow, ProductError>> | { save: string } }[]
}

const chunks = <T,>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size))

/**
 * Imports checked rows: a row whose code (SKU) is already in the list
 * updates that product, the rest are added. Row numbers in `failed`
 * count from 1 (the first row after the heading).
 */
export async function importProducts(
  db: SupabaseClient,
  args: { accountId: string; userId: string; rows: Record<string, unknown>[] },
): Promise<ImportResult> {
  const currency = await workspaceCurrency(db, args.accountId)
  const result: ImportResult = { created: 0, updated: 0, failed: [] }
  const good: { row: number; data: ProductRow }[] = []
  args.rows.slice(0, MAX_IMPORT_ROWS).forEach((input, i) => {
    const c = checkProduct(input, { currency })
    if (c.ok) good.push({ row: i + 1, data: c.row })
    else result.failed.push({ row: i + 1, errors: c.errors })
  })

  // A code seen twice in the file: the later row wins.
  const bySku = new Map<string, { row: number; data: ProductRow }>()
  const noSku: { row: number; data: ProductRow }[] = []
  for (const g of good) {
    if (g.data.sku) bySku.set(g.data.sku.toLowerCase(), g)
    else noSku.push(g)
  }

  const existing = new Map<string, string>()
  for (const part of chunks([...bySku.values()].map((g) => g.data.sku as string), 200)) {
    const { data } = await db.from('products').select('id, sku').eq('account_id', args.accountId).in('sku', part)
    for (const r of (data ?? []) as { id: string; sku: string }[]) existing.set(r.sku.toLowerCase(), r.id)
  }
  // Codes differing only in letter case aren't found by .in(); look those up too.
  const missing = [...bySku.keys()].filter((k) => !existing.has(k))
  if (missing.length) {
    const { data } = await db.from('products').select('id, sku').eq('account_id', args.accountId).not('sku', 'is', null).limit(5000)
    for (const r of (data ?? []) as { id: string; sku: string }[]) if (bySku.has(r.sku.toLowerCase()) && !existing.has(r.sku.toLowerCase())) existing.set(r.sku.toLowerCase(), r.id)
  }

  const toUpdate: { id: string; row: number; data: ProductRow }[] = []
  const toInsert: { row: number; data: ProductRow }[] = [...noSku]
  for (const [key, g] of bySku) {
    const id = existing.get(key)
    if (id) toUpdate.push({ id, ...g })
    else toInsert.push(g)
  }

  for (const part of chunks(toInsert, 200)) {
    const { error } = await db.from('products').insert(
      part.map((g) => ({ ...g.data, account_id: args.accountId, source: 'import', created_by: args.userId, updated_by: args.userId })),
    )
    if (error) {
      // Save one by one so a single bad row doesn't lose the rest.
      for (const g of part) {
        const { error: e } = await db.from('products').insert({ ...g.data, account_id: args.accountId, source: 'import', created_by: args.userId, updated_by: args.userId })
        if (e) result.failed.push({ row: g.row, errors: { save: e.message.slice(0, 200) } })
        else result.created++
      }
    } else result.created += part.length
  }
  for (const part of chunks(toUpdate, 20)) {
    await Promise.all(
      part.map(async (u) => {
        const { error } = await db.from('products').update({ ...u.data, updated_by: args.userId }).eq('id', u.id).eq('account_id', args.accountId)
        if (error) result.failed.push({ row: u.row, errors: { save: error.message.slice(0, 200) } })
        else result.updated++
      }),
    )
  }
  result.failed.sort((a, b) => a.row - b.row)
  return result
}

export async function loadProduct(db: SupabaseClient, accountId: string, id: string): Promise<Product | null> {
  const { data } = await db.from('products').select(PRODUCT_COLUMNS).eq('id', id).eq('account_id', accountId).maybeSingle()
  return parseProduct(data)
}
