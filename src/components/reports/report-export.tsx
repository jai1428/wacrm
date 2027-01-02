'use client'

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, type ReactNode } from 'react'
import { Download, FileSpreadsheet, Printer } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { downloadWorkbook, parseCsv, type Sheet } from '@/lib/reports/xlsx'
import { cn } from '@/lib/utils'

interface ExportTable {
  title: string
  build: () => string
}

interface ExportRegistry {
  register: (id: string, table: ExportTable) => void
  unregister: (id: string) => void
  tables: () => ExportTable[]
}

const ExportContext = createContext<ExportRegistry | null>(null)

/** Collects the tables on the open tab so they can be downloaded together. */
export function ReportExportProvider({ children }: { children: ReactNode }) {
  const map = useRef(new Map<string, ExportTable>())
  const register = useCallback((id: string, table: ExportTable) => {
    map.current.set(id, table)
  }, [])
  const unregister = useCallback((id: string) => {
    map.current.delete(id)
  }, [])
  const tables = useCallback(() => [...map.current.values()], [])
  const value = useMemo(() => ({ register, unregister, tables }), [register, unregister, tables])
  return <ExportContext.Provider value={value}>{children}</ExportContext.Provider>
}

/** A report table offers itself to the Excel download while it's on screen. */
export function useExportTable(table: ExportTable | null) {
  const ctx = useContext(ExportContext)
  const id = useId()
  const latest = useRef(table)
  useEffect(() => {
    latest.current = table
  })
  const present = table != null
  const title = table?.title ?? ''
  useEffect(() => {
    if (!ctx || !present) return
    ctx.register(id, { title, build: () => latest.current?.build() ?? '' })
    return () => ctx.unregister(id)
  }, [ctx, id, present, title])
}

/** Excel (every table on the tab, one sheet each) and PDF (the browser's print, menus hidden). */
export function ExportMenu({ filename, about }: { filename: string; about: [string, string][] }) {
  const t = useTranslations('Reports.export')
  const ctx = useContext(ExportContext)

  const excel = () => {
    const tables = ctx?.tables() ?? []
    if (!tables.length) {
      toast.error(t('excelEmpty'))
      return
    }
    const sheets: Sheet[] = [
      { name: t('aboutSheet'), rows: [[t('aboutField'), t('aboutValue')], ...about] },
      ...tables.map((x) => ({ name: x.title, rows: parseCsv(x.build()) })),
    ]
    downloadWorkbook(`${filename}.xlsx`, sheets)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'print:hidden')}>
        <Download className="mr-1.5 size-4" aria-hidden />
        {t('download')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={excel}>
          <FileSpreadsheet className="mr-2 size-4" aria-hidden />
          <div>
            <div>{t('excel')}</div>
            <div className="text-xs text-muted-foreground">{t('excelHint')}</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTimeout(() => window.print(), 50)}>
          <Printer className="mr-2 size-4" aria-hidden />
          <div>
            <div>{t('pdf')}</div>
            <div className="text-xs text-muted-foreground">{t('pdfHint')}</div>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
