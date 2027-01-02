'use client'

import { useRef, useState, type FormEvent } from 'react'
import { FileText, ImagePlus, Loader2, Plus, Trash2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { LIMITS, PRICE_TYPES, type PriceType, type Product, type ProductError, type Spec } from '@/lib/catalog/products'
import { MEDIA_MAX_BYTES, MEDIA_MAX_BYTES_BY_KIND, uploadAccountMedia } from '@/lib/storage/upload-media'

interface Draft {
  name: string
  sku: string
  category: string
  description: string
  priceType: PriceType
  price: string
  priceMax: string
  currency: string
  unit: string
  minOrder: string
  taxRate: string
  taxCode: string
  stock: string
  link: string
  images: string[]
  brochureUrl: string | null
  brochureName: string | null
  specs: Spec[]
  active: boolean
}

const s = (v: number | null) => (v == null ? '' : String(v))

function toDraft(p: Product | null, currency: string): Draft {
  return {
    name: p?.name ?? '',
    sku: p?.sku ?? '',
    category: p?.category ?? '',
    description: p?.description ?? '',
    priceType: p?.priceType ?? 'fixed',
    price: s(p?.price ?? null),
    priceMax: s(p?.priceMax ?? null),
    currency: p?.currency ?? currency,
    unit: p?.unit ?? '',
    minOrder: s(p?.minOrder ?? null),
    taxRate: s(p?.taxRate ?? null),
    taxCode: p?.taxCode ?? '',
    stock: s(p?.stock ?? null),
    link: p?.link ?? '',
    images: p?.images ?? [],
    brochureUrl: p?.brochureUrl ?? null,
    brochureName: p?.brochureName ?? null,
    specs: p?.specs.length ? p.specs : [],
    active: p?.active ?? true,
  }
}

const IMAGE_TYPES = 'image/png,image/jpeg,image/webp'

/** Add or edit a product. Owners and admins (the API checks too). */
export function ProductForm({
  open,
  onOpenChange,
  product,
  currency,
  categories,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  product: Product | null
  currency: string
  categories: string[]
  onSaved: (p: Product) => void
}) {
  const t = useTranslations('Products')
  const [draft, setDraft] = useState<Draft>(() => toDraft(product, currency))
  const [errors, setErrors] = useState<Record<string, ProductError | 'duplicate'>>({})
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<'image' | 'brochure' | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const brochureInput = useRef<HTMLInputElement>(null)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const err = (k: string) => (errors[k] ? <p className="text-xs text-destructive">{t(`errors.${errors[k]}`)}</p> : null)

  const upload = async (kind: 'image' | 'brochure', files: FileList | null) => {
    const list = [...(files ?? [])]
    if (!list.length) return
    setUploading(kind)
    try {
      for (const file of kind === 'image' ? list.slice(0, LIMITS.images - draft.images.length) : list.slice(0, 1)) {
        const max = kind === 'image' ? MEDIA_MAX_BYTES_BY_KIND.image : MEDIA_MAX_BYTES
        if (file.size > max) {
          toast.error(t('form.fileTooBig', { name: file.name, mb: Math.round(max / 1024 / 1024) }))
          continue
        }
        if (kind === 'brochure' && file.type !== 'application/pdf') {
          toast.error(t('form.pdfOnly'))
          continue
        }
        const { mediaUrl } = await uploadAccountMedia('flow-media', file)
        if (kind === 'image') setDraft((d) => ({ ...d, images: [...d.images, mediaUrl].slice(0, LIMITS.images) }))
        else setDraft((d) => ({ ...d, brochureUrl: mediaUrl, brochureName: file.name.slice(0, LIMITS.brochureName) }))
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('form.uploadFailed'))
    } finally {
      setUploading(null)
      if (imageInput.current) imageInput.current.value = ''
      if (brochureInput.current) brochureInput.current.value = ''
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setErrors({})
    try {
      const res = await fetch(product ? `/api/products/${product.id}` : '/api/products', {
        method: product ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          specs: draft.specs.filter((sp) => sp.label.trim() && sp.value.trim()),
        }),
      })
      const body = (await res.json().catch(() => ({}))) as { product?: Product; errors?: Record<string, ProductError | 'duplicate'> }
      if (!res.ok || !body.product) {
        if (body.errors) setErrors(body.errors)
        toast.error(body.errors ? t('form.fixErrors') : t('form.saveFailed'))
        return
      }
      toast.success(product ? t('form.saved') : t('form.added'))
      onSaved(body.product)
      onOpenChange(false)
    } catch {
      toast.error(t('form.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? t('form.editTitle') : t('form.addTitle')}</DialogTitle>
          <DialogDescription>{t('form.description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <section className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="p-name">{t('fields.name')}</Label>
              <Input id="p-name" value={draft.name} maxLength={LIMITS.name} onChange={(e) => set('name', e.target.value)} placeholder={t('form.namePlaceholder')} autoFocus />
              {err('name')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-sku">{t('fields.sku')}</Label>
              <Input id="p-sku" value={draft.sku} maxLength={LIMITS.sku} onChange={(e) => set('sku', e.target.value)} />
              {errors.sku === 'duplicate' ? <p className="text-xs text-destructive">{t('errors.duplicateSku')}</p> : err('sku')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-category">{t('fields.category')}</Label>
              <Input id="p-category" list="product-categories" value={draft.category} maxLength={LIMITS.category} onChange={(e) => set('category', e.target.value)} />
              <datalist id="product-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="p-description">{t('fields.description')}</Label>
              <Textarea id="p-description" rows={3} value={draft.description} maxLength={LIMITS.description} onChange={(e) => set('description', e.target.value)} />
              {err('description')}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">{t('form.priceSection')}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{t('fields.priceType')}</Label>
                <Select value={draft.priceType} onValueChange={(v) => set('priceType', v as PriceType)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRICE_TYPES.map((pt) => (
                      <SelectItem key={pt} value={pt}>
                        {t(`priceType.${pt}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {draft.priceType !== 'on_request' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="p-price">{draft.priceType === 'range' ? t('fields.priceFrom') : t('fields.price')}</Label>
                  <Input id="p-price" inputMode="decimal" value={draft.price} onChange={(e) => set('price', e.target.value)} />
                  {err('price')}
                </div>
              ) : null}
              {draft.priceType === 'range' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="p-price-max">{t('fields.priceTo')}</Label>
                  <Input id="p-price-max" inputMode="decimal" value={draft.priceMax} onChange={(e) => set('priceMax', e.target.value)} />
                  {err('price_max')}
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="p-currency">{t('fields.currency')}</Label>
                <Input id="p-currency" value={draft.currency} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
                {err('currency')}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-unit">{t('fields.unit')}</Label>
                <Input id="p-unit" value={draft.unit} maxLength={LIMITS.unit} onChange={(e) => set('unit', e.target.value)} placeholder={t('form.unitPlaceholder')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-min">{t('fields.minOrder')}</Label>
                <Input id="p-min" inputMode="decimal" value={draft.minOrder} onChange={(e) => set('minOrder', e.target.value)} />
                {err('min_order')}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-tax">{t('fields.taxRate')}</Label>
                <Input id="p-tax" inputMode="decimal" value={draft.taxRate} onChange={(e) => set('taxRate', e.target.value)} placeholder="18" />
                {err('tax_rate')}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-taxcode">{t('fields.taxCode')}</Label>
                <Input id="p-taxcode" value={draft.taxCode} maxLength={LIMITS.taxCode} onChange={(e) => set('taxCode', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-stock">{t('fields.stock')}</Label>
                <Input id="p-stock" inputMode="numeric" value={draft.stock} onChange={(e) => set('stock', e.target.value)} placeholder={t('form.stockPlaceholder')} />
                {err('stock')}
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">{t('form.mediaSection')}</h3>
            <div className="flex flex-wrap gap-2">
              {draft.images.map((url, i) => (
                <div key={url} className="group relative size-20 overflow-hidden rounded-md border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="size-full object-cover" />
                  <button
                    type="button"
                    onClick={() => set('images', draft.images.filter((_, j) => j !== i))}
                    className="absolute right-1 top-1 rounded-full bg-background/90 p-0.5 text-foreground shadow-sm"
                    aria-label={t('form.removeImage')}
                  >
                    <X className="size-3.5" />
                  </button>
                  {i === 0 ? <span className="absolute bottom-0 left-0 right-0 bg-background/80 text-center text-[10px] text-foreground">{t('form.mainImage')}</span> : null}
                </div>
              ))}
              {draft.images.length < LIMITS.images ? (
                <button
                  type="button"
                  onClick={() => imageInput.current?.click()}
                  disabled={uploading !== null}
                  className="flex size-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-muted"
                >
                  {uploading === 'image' ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                  {t('form.addImage')}
                </button>
              ) : null}
              <input ref={imageInput} type="file" accept={IMAGE_TYPES} multiple hidden onChange={(e) => void upload('image', e.target.files)} />
            </div>
            {err('images')}
            <div className="flex flex-wrap items-center gap-2">
              {draft.brochureUrl ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-sm">
                  <FileText className="size-4 text-muted-foreground" />
                  {draft.brochureName || t('form.brochure')}
                  <button type="button" onClick={() => setDraft((d) => ({ ...d, brochureUrl: null, brochureName: null }))} aria-label={t('form.removeBrochure')}>
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={() => brochureInput.current?.click()} disabled={uploading !== null}>
                  {uploading === 'brochure' ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <FileText className="mr-1.5 size-4" />}
                  {t('form.addBrochure')}
                </Button>
              )}
              <input ref={brochureInput} type="file" accept="application/pdf" hidden onChange={(e) => void upload('brochure', e.target.files)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-link">{t('fields.link')}</Label>
              <Input id="p-link" type="url" value={draft.link} onChange={(e) => set('link', e.target.value)} placeholder="https://" />
              {err('link')}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-foreground">{t('form.specsSection')}</h3>
            {draft.specs.map((sp, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={sp.label}
                  maxLength={LIMITS.specLabel}
                  placeholder={t('form.specLabel')}
                  aria-label={t('form.specLabel')}
                  onChange={(e) => set('specs', draft.specs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  className="w-2/5"
                />
                <Input
                  value={sp.value}
                  maxLength={LIMITS.specValue}
                  placeholder={t('form.specValue')}
                  aria-label={t('form.specValue')}
                  onChange={(e) => set('specs', draft.specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => set('specs', draft.specs.filter((_, j) => j !== i))} aria-label={t('form.removeSpec')}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            {draft.specs.length < LIMITS.specs ? (
              <Button type="button" variant="outline" size="sm" onClick={() => set('specs', [...draft.specs, { label: '', value: '' }])}>
                <Plus className="mr-1.5 size-4" />
                {t('form.addSpec')}
              </Button>
            ) : null}
            {err('specs')}
          </section>

          <label className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span>
              <span className="font-medium text-foreground">{t('fields.active')}</span>
              <span className="block text-xs text-muted-foreground">{t('form.activeHint')}</span>
            </span>
            <Switch checked={draft.active} onCheckedChange={(v) => set('active', v)} />
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('form.cancel')}
            </Button>
            <Button type="submit" disabled={saving || uploading !== null}>
              {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              {product ? t('form.save') : t('form.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
