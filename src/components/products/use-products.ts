'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

import { useAuth } from '@/hooks/use-auth'
import { PRODUCT_COLUMNS, formatPrice, parseProduct, type CaptionWords, type Product } from '@/lib/catalog/products'
import { createClient } from '@/lib/supabase/client'

/** The workspace's products (RLS: everyone in the workspace can read them). */
export function useProducts(opts: { activeOnly?: boolean; enabled?: boolean } = {}) {
  const { accountId } = useAuth()
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState(false)
  const enabled = opts.enabled !== false
  const activeOnly = opts.activeOnly === true

  const load = useCallback(async () => {
    if (!accountId) return
    let q = createClient().from('products').select(PRODUCT_COLUMNS).eq('account_id', accountId).order('name').limit(5000)
    if (activeOnly) q = q.eq('active', true)
    const { data, error: e } = await q
    if (e) {
      setError(true)
      return
    }
    setError(false)
    setProducts(((data ?? []) as unknown[]).map(parseProduct).filter((p): p is Product => !!p))
  }, [accountId, activeOnly])

  useEffect(() => {
    if (!enabled) return
    const id = setTimeout(() => void load(), 0)
    return () => clearTimeout(id)
  }, [enabled, load])

  return { products, error, reload: load, setProducts }
}

/** Words for prices and product cards, in the person's language. */
export function useCaptionWords(): CaptionWords {
  const t = useTranslations('Products')
  return {
    onRequest: t('price.onRequest'),
    perUnit: (price, unit) => t('price.perUnit', { price, unit }),
    price: t('card.price'),
    minOrder: (qty, unit) => (unit ? t('card.minOrderUnit', { qty, unit }) : t('card.minOrder', { qty })),
    inStock: (qty) => t('card.inStock', { qty }),
    outOfStock: t('card.outOfStock'),
    more: t('card.more'),
  }
}

export { formatPrice }
