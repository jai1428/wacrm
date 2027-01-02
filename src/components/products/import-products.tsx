'use client'

import { useMemo, useRef, useState } from 'react'
import { Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, autoMapHeaders, checkProduct, rowsToInput, type Cell, type ColumnMap } from '@/lib/catalog/products'
import { readXlsx } from '@/lib/catalog/xlsx-read'
import { downloadWorkbook, parseCsv } from '@/lib/reports/xlsx'

interface Parsed {
  fileName: string
  headers: string[]
  rows: Cell[][]
}

interface Result {
  created: number
  updated: number
  failed: { row: number; errors: Record<string, string> }[]
}

const SKIP = '__skip'
const SPEC = '__spec'

const SAMPLE: Cell[][] = [
  ['Name', 'SKU', 'Category', 'Price', 'Unit', 'MOQ', 'GST %', 'HSN', 'Description', 'Spec: Size', 'Spec: Material', 'Image URL'],
  ['Steel storage rack', 'SR-100', 'Racks', 4500, 'piece', 5, 18, '9403', 'Heavy duty, 5 shelves', '6 x 3 ft', 'MS steel', ''],
  ['Vitrified floor tile', 'VT-22', 'Tiles', '40-65', 'sq ft', 500, 18, '6907', '', '2 x 2 ft', 'Vitrified', ''],
  ['Custom modular kitchen', '', 'Services', 'On request', '', '', '', '', 'Designed to your space', '', '', ''],
]

/** Import products from a CSV or Excel file. Owners and admins. */
export function ImportProducts({ open, onOpenChange, currency, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; currency: string; onDone: () => void }) {
  const t = useTranslations('Products.import')
  const tf = useTranslations('Products.fields')
  const input = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [columns, setColumns] = useState<ColumnMap[]>([])
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  const reset = () => {
    setParsed(null)
    setColumns([])
    setResult(null)
  }

  const read = async (file: File | undefined) => {
    if (!file) return
    setReading(true)
    setResult(null)
    try {
      let rows: Cell[][]
      if (/\.xlsx$/i.test(file.name)) rows = await readXlsx(new Uint8Array(await file.arrayBuffer()))
      else if (/\.(csv|txt)$/i.test(file.name)) rows = parseCsv(await file.text())
      else {
        toast.error(t('wrongType'))
        return
      }
      const start = rows.findIndex((r) => r.some((c) => c != null && String(c).trim() !== ''))
      if (start < 0 || rows.length - start < 2) {
        toast.error(t('empty'))
        return
      }
      const headers = rows[start].map((c) => (c == null ? '' : String(c).trim()))
      const body = rows.slice(start + 1)
      setParsed({ fileName: file.name, headers, rows: body })
      setColumns(autoMapHeaders(headers))
    } catch {
      toast.error(t('readFailed'))
    } finally {
      setReading(false)
      if (input.current) input.current.value = ''
    }
  }

  const inputs = useMemo(() => (parsed ? rowsToInput(parsed.rows, columns) : []), [parsed, columns])
  const checks = useMemo(() => inputs.map((i) => checkProduct(i, { currency })), [inputs, currency])
  const ready = checks.filter((c) => c.ok).length
  const hasName = columns.includes('name')

  const valueOf = (c: ColumnMap) => (c == null ? SKIP : typeof c === 'object' ? SPEC : c)
  const setColumn = (i: number, v: string) =>
    setColumns((cols) =>
      cols.map((c, j) => {
        if (j === i) return v === SKIP ? null : v === SPEC ? { spec: parsed?.headers[i] || t('spec') } : (v as ColumnMap)
        // A field can only be one column.
        return v !== SKIP && v !== SPEC && c === v ? null : c
      }),
    )

  const save = async () => {
    if (!inputs.length) return
    setSaving(true)
    try {
      const res = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: inputs.slice(0, MAX_IMPORT_ROWS) }),
      })
      const body = (await res.json().catch(() => ({}))) as Result & { error?: string }
      if (!res.ok) {
        toast.error(body.error ?? t('failed'))
        return
      }
      setResult(body)
      onDone()
    } catch {
      toast.error(t('failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description', { max: MAX_IMPORT_ROWS })}</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-md bg-status-good/10 px-3 py-2 text-status-good">{t('done', { created: result.created, updated: result.updated })}</p>
            {result.failed.length ? (
              <div>
                <p className="font-medium text-foreground">{t('failedRows', { count: result.failed.length })}</p>
                <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-muted-foreground">
                  {result.failed.slice(0, 50).map((f) => (
                    <li key={f.row}>{t('rowProblem', { row: f.row, fields: Object.keys(f.errors).join(', ') })}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : !parsed ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border px-6 py-10 text-sm text-muted-foreground hover:bg-muted"
            >
              {reading ? <Loader2 className="size-6 animate-spin" /> : <FileSpreadsheet className="size-6" />}
              <span className="font-medium text-foreground">{t('choose')}</span>
              <span>{t('chooseHint')}</span>
            </button>
            <input ref={input} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => void read(e.target.files?.[0])} />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              <span>{t('sampleHint')}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => downloadWorkbook('products-sample', [{ name: 'Products', rows: SAMPLE }])}>
                <Download className="mr-1.5 size-4" />
                {t('sample')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('columnsHint', { file: parsed.fileName, count: inputs.length })}</p>
            <div className="max-h-72 overflow-y-auto rounded-md border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('column')}</th>
                    <th className="px-3 py-2 font-medium">{t('example')}</th>
                    <th className="px-3 py-2 font-medium">{t('useAs')}</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.headers.map((h, i) => {
                    const example = parsed.rows.find((r) => r[i] != null && String(r[i]).trim() !== '')?.[i]
                    return (
                      <tr key={i} className="border-t border-border">
                        <td className="px-3 py-1.5 font-medium text-foreground">{h || t('noHeading', { n: i + 1 })}</td>
                        <td className="max-w-48 truncate px-3 py-1.5 text-muted-foreground">{example == null ? '–' : String(example)}</td>
                        <td className="px-3 py-1.5">
                          <Select value={valueOf(columns[i] ?? null)} onValueChange={(v) => setColumn(i, String(v))}>
                            <SelectTrigger className="h-8 w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={SKIP}>{t('leaveOut')}</SelectItem>
                              {IMPORT_FIELDS.map((f) => (
                                <SelectItem key={f} value={f}>
                                  {tf(f)}
                                </SelectItem>
                              ))}
                              <SelectItem value={SPEC}>{t('spec')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {!hasName ? (
              <p className="text-sm text-destructive">{t('needName')}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('summary', { ready, problems: inputs.length - ready })}
                {inputs.length > MAX_IMPORT_ROWS ? ` ${t('tooMany', { max: MAX_IMPORT_ROWS })}` : ''}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{t('skuHint')}</p>
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => onOpenChange(false)}>{t('close')}</Button>
          ) : parsed ? (
            <>
              <Button variant="outline" onClick={reset}>
                {t('otherFile')}
              </Button>
              <Button onClick={() => void save()} disabled={!hasName || !ready || saving}>
                {saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Upload className="mr-1.5 size-4" />}
                {t('importCount', { count: Math.min(inputs.length, MAX_IMPORT_ROWS) })}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
