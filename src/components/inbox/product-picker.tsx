'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { FileText, Package, Search, Send } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatPrice, useCaptionWords, useProducts } from '@/components/products/use-products'
import { matchesSearch, priceText, productCaption, type Product } from '@/lib/catalog/products'

export type ProductPick =
  | { kind: 'card'; product: Product; caption: string }
  | { kind: 'brochure'; product: Product }

/**
 * Pick a product to send in this chat (roadmap #81). The card (main
 * image with the product's details) or its brochure goes into the
 * composer so the teammate can check it before sending.
 */
export function ProductPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (pick: ProductPick) => void }) {
  const t = useTranslations('Products.picker')
  const { products } = useProducts({ activeOnly: true, enabled: open })
  const words = useCaptionWords()
  const [q, setQ] = useState('')
  const shown = useMemo(() => (products ?? []).filter((p) => matchesSearch(p, q)).slice(0, 100), [products, q])

  const pick = (p: ProductPick) => {
    onPick(p)
    onOpenChange(false)
    setQ('')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {products && products.length ? (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} className="pl-8" aria-label={t('search')} autoFocus />
          </div>
        ) : null}
        {!products ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('loading')}</p>
        ) : !products.length ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            <p>{t('empty')}</p>
            <Link href="/products" className="mt-2 inline-block text-primary underline-offset-4 hover:underline">
              {t('openProducts')}
            </Link>
          </div>
        ) : !shown.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('noMatch')}</p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {shown.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <div className="size-10 shrink-0 overflow-hidden rounded bg-muted">
                  {p.images[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.images[0]} alt="" className="size-full object-cover" loading="lazy" />
                  ) : (
                    <Package className="m-2.5 size-5 text-muted-foreground" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{priceText(p, formatPrice, words)}</p>
                </div>
                {p.brochureUrl ? (
                  <Button variant="ghost" size="sm" onClick={() => pick({ kind: 'brochure', product: p })} title={t('brochure')}>
                    <FileText className="size-4" />
                    <span className="sr-only">{t('brochure')}</span>
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => pick({ kind: 'card', product: p, caption: productCaption(p, formatPrice, words) })}>
                  <Send className="mr-1.5 size-3.5" />
                  {t('choose')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
