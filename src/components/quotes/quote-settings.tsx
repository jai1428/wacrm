'use client'

import { useRef, useState, type FormEvent } from 'react'
import { ImagePlus, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { TAX_MODES, type QuoteSettings, type TaxMode } from '@/lib/quotes/quotes'
import { uploadAccountMedia } from '@/lib/storage/upload-media'

const LOGO_TYPES = 'image/png,image/jpeg,image/webp'
const LOGO_MAX_UPLOAD = 5 * 1024 * 1024

/**
 * Turns the chosen image into a JPEG on white, at most 800 × 400 px, so
 * it prints sharply in the PDF and stays small (transparent PNGs too).
 */
async function logoAsJpeg(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 800 / bitmap.width, 400 / bitmap.height)
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) throw new Error('encode')
  return new File([blob], 'quotation-logo.jpg', { type: 'image/jpeg' })
}

/** Business details printed on quotations, numbering and defaults. Owners and admins. */
export function QuoteSettingsDialog({ open, onOpenChange, settings, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; settings: QuoteSettings; onSaved: (s: QuoteSettings) => void }) {
  const t = useTranslations('Quotes.settings')
  const tq = useTranslations('Quotes')
  const [s, setS] = useState(settings)
  const [saving, setSaving] = useState(false)
  const [bad, setBad] = useState<string | null>(null)
  const set = <K extends keyof QuoteSettings>(k: K, v: QuoteSettings[K]) => setS((x) => ({ ...x, [k]: v }))
  const [uploading, setUploading] = useState(false)
  const logoInput = useRef<HTMLInputElement>(null)

  const uploadLogo = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setUploading(true)
    try {
      if (file.size > LOGO_MAX_UPLOAD || !LOGO_TYPES.split(',').includes(file.type)) throw new Error('type')
      const { mediaUrl } = await uploadAccountMedia('flow-media', await logoAsJpeg(file))
      set('logoUrl', mediaUrl)
    } catch {
      toast.error(t('logoFailed'))
    } finally {
      setUploading(false)
      if (logoInput.current) logoInput.current.value = ''
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setBad(null)
    try {
      const res = await fetch('/api/quotations/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) })
      const body = (await res.json().catch(() => ({}))) as { settings?: QuoteSettings; field?: string }
      if (!res.ok || !body.settings) {
        setBad(body.field ?? null)
        toast.error(t('saveFailed'))
        return
      }
      onSaved(body.settings)
      toast.success(t('saved'))
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  const field = (key: keyof QuoteSettings, label: string, opts: { multiline?: boolean; max: number; placeholder?: string } = { max: 200 }) => (
    <div className="space-y-1.5">
      <Label htmlFor={`qs-${key}`}>{label}</Label>
      {opts.multiline ? (
        <Textarea id={`qs-${key}`} rows={3} value={(s[key] as string | null) ?? ''} maxLength={opts.max} onChange={(e) => set(key, (e.target.value || null) as never)} placeholder={opts.placeholder} />
      ) : (
        <Input id={`qs-${key}`} value={(s[key] as string | null) ?? ''} maxLength={opts.max} onChange={(e) => set(key, (e.target.value || null) as never)} placeholder={opts.placeholder} />
      )}
      {bad === key ? <p className="text-xs text-destructive">{t('invalid')}</p> : null}
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">{t('business')}</h3>
            {field('businessName', t('businessName'), { max: 200 })}
            {field('businessAddress', t('businessAddress'), { multiline: true, max: 600 })}
            <div className="grid gap-3 sm:grid-cols-2">
              {field('businessTaxId', t('businessTaxId'), { max: 40, placeholder: '22AAAAA0000A1Z5' })}
              {field('businessPhone', t('businessPhone'), { max: 40 })}
            </div>
            {field('businessEmail', t('businessEmail'), { max: 200 })}
            <div className="space-y-1.5">
              <Label>{t('logoUrl')}</Label>
              <div className="flex items-center gap-3">
                {s.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.logoUrl} alt="" className="h-14 w-auto max-w-[180px] rounded border border-border bg-white object-contain p-1" />
                ) : null}
                <Button type="button" variant="outline" size="sm" onClick={() => logoInput.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                  {s.logoUrl ? t('changeLogo') : t('uploadLogo')}
                </Button>
                {s.logoUrl ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set('logoUrl', null)} disabled={uploading}>
                    {t('removeLogo')}
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">{t('logoHint')}</p>
              {bad === 'logoUrl' ? <p className="text-xs text-destructive">{t('invalid')}</p> : null}
              <input ref={logoInput} type="file" accept={LOGO_TYPES} hidden onChange={(e) => void uploadLogo(e.target.files)} />
            </div>
          </section>
          <section className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">{t('numbering')}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="qs-prefix">{t('prefix')}</Label>
                <Input id="qs-prefix" value={s.prefix} maxLength={10} onChange={(e) => set('prefix', e.target.value)} />
                {bad === 'prefix' ? <p className="text-xs text-destructive">{t('invalid')}</p> : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qs-valid">{t('validityDays')}</Label>
                <Input id="qs-valid" inputMode="numeric" value={String(s.validityDays)} onChange={(e) => set('validityDays', Number(e.target.value) || 0)} />
                {bad === 'validityDays' ? <p className="text-xs text-destructive">{t('invalid')}</p> : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qs-remind">{t('reminderDays')}</Label>
                <Input id="qs-remind" inputMode="numeric" value={String(s.reminderDays)} onChange={(e) => set('reminderDays', Number(e.target.value) || 0)} />
                {bad === 'reminderDays' ? <p className="text-xs text-destructive">{t('invalid')}</p> : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t('numberingHint', { example: `${s.prefix || 'Q'}-${new Date().getFullYear()}-0001` })}</p>
            <div className="space-y-1.5">
              <Label>{t('taxMode')}</Label>
              <Select value={s.taxMode} onValueChange={(v) => set('taxMode', v as TaxMode)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TAX_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {tq(`taxModes.${m}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </section>
          <section className="space-y-3">
            <h3 className="text-sm font-medium text-foreground">{t('defaults')}</h3>
            {field('notes', t('notes'), { multiline: true, max: 2000 })}
            {field('terms', t('terms'), { multiline: true, max: 4000, placeholder: t('termsPlaceholder') })}
          </section>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
