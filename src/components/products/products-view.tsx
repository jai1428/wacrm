'use client'

import { useMemo, useState } from 'react'
import { FileText, MoreHorizontal, Package, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { PageHeader } from '@/components/layout/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/dashboard/skeleton'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { categoriesOf, matchesSearch, priceText, type Product } from '@/lib/catalog/products'
import { ImportProducts } from './import-products'
import { ProductForm } from './product-form'
import { formatPrice, useCaptionWords, useProducts } from './use-products'

const ALL = '__all'

/** Products (roadmap #81): the workspace's products and services. */
export function ProductsView() {
  const t = useTranslations('Products')
  const { accountRole, defaultCurrency } = useAuth()
  const manager = accountRole ? canEditSettings(accountRole) : false
  const { products, error, reload, setProducts } = useProducts()
  const words = useCaptionWords()
  const currency = defaultCurrency || 'INR'

  const [q, setQ] = useState('')
  const [category, setCategory] = useState(ALL)
  const [showHidden, setShowHidden] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [importOpen, setImportOpen] = useState(false)

  const categories = useMemo(() => categoriesOf(products ?? []), [products])
  const shown = useMemo(
    () =>
      (products ?? []).filter(
        (p) => (showHidden || p.active) && (category === ALL || p.category?.toLowerCase() === category.toLowerCase()) && matchesSearch(p, q),
      ),
    [products, showHidden, category, q],
  )
  const hiddenCount = (products ?? []).filter((p) => !p.active).length

  const openForm = (p: Product | null) => {
    setEditing(p)
    setFormKey((k) => k + 1)
    setFormOpen(true)
  }

  const remove = async (p: Product) => {
    if (!window.confirm(t('deleteConfirm', { name: p.name }))) return
    const res = await fetch(`/api/products/${p.id}`, { method: 'DELETE' })
    if (!res.ok) {
      toast.error(t('deleteFailed'))
      return
    }
    setProducts((list) => (list ?? []).filter((x) => x.id !== p.id))
    toast.success(t('deleted'))
  }

  const saved = (p: Product) =>
    setProducts((list) => {
      const rest = (list ?? []).filter((x) => x.id !== p.id)
      return [...rest, p].sort((a, b) => a.name.localeCompare(b.name))
    })

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Package}
        title={t('title')}
        description={manager ? t('descriptionManager') : t('descriptionAgent')}
        actions={
          manager ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="mr-1.5 size-4" />
                {t('importButton')}
              </Button>
              <Button onClick={() => openForm(null)}>
                <Plus className="mr-1.5 size-4" />
                {t('addButton')}
              </Button>
            </div>
          ) : null
        }
      />

      {products && products.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} className="pl-8" aria-label={t('search')} />
          </div>
          {categories.length ? (
            <Select value={category} onValueChange={(v) => setCategory(String(v))}>
              <SelectTrigger className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('allCategories')}</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {hiddenCount ? (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Switch checked={showHidden} onCheckedChange={setShowHidden} />
              {t('showHidden', { count: hiddenCount })}
            </label>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
      ) : !products ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : !products.length ? (
        <div className="rounded-lg border border-dashed border-border px-6 py-14 text-center">
          <Package className="mx-auto size-8 text-muted-foreground" aria-hidden />
          <p className="mt-3 font-medium text-foreground">{t('emptyTitle')}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{manager ? t('emptyManager') : t('emptyAgent')}</p>
          {manager ? (
            <div className="mt-4 flex justify-center gap-2">
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="mr-1.5 size-4" />
                {t('importButton')}
              </Button>
              <Button onClick={() => openForm(null)}>
                <Plus className="mr-1.5 size-4" />
                {t('addButton')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : !shown.length ? (
        <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('noMatch')}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {shown.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="size-12 shrink-0 overflow-hidden rounded-md bg-muted">
                {p.images[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.images[0]} alt="" className="size-full object-cover" loading="lazy" />
                ) : (
                  <Package className="m-3.5 size-5 text-muted-foreground" aria-hidden />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-foreground">{p.name}</span>
                  {!p.active ? <Badge variant="secondary">{t('hidden')}</Badge> : null}
                  {p.brochureUrl ? <FileText className="size-3.5 text-muted-foreground" aria-label={t('hasBrochure')} /> : null}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {[p.sku, p.category, p.minOrder != null ? t('moq', { qty: p.minOrder, unit: p.unit ?? '' }).trim() : null].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="hidden text-right text-sm sm:block">
                <p className="font-medium tabular-nums text-foreground">{priceText(p, formatPrice, words)}</p>
                <p className="text-xs text-muted-foreground">
                  {p.stock == null ? (p.taxRate != null ? t('taxLine', { rate: p.taxRate }) : '') : p.stock > 0 ? t('stockLine', { qty: p.stock }) : t('outOfStock')}
                </p>
              </div>
              {manager ? (
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('actions')}>
                    <MoreHorizontal className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openForm(p)}>
                      <Pencil className="mr-2 size-4" />
                      {t('edit')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void remove(p)} className="text-destructive">
                      <Trash2 className="mr-2 size-4" />
                      {t('delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {manager ? (
        <>
          <ProductForm key={formKey} open={formOpen} onOpenChange={setFormOpen} product={editing} currency={currency} categories={categories} onSaved={saved} />
          <ImportProducts open={importOpen} onOpenChange={setImportOpen} currency={currency} onDone={() => void reload()} />
        </>
      ) : null}
    </div>
  )
}
