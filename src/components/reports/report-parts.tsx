'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Download } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/dashboard/skeleton'
import { useExportTable } from './report-export'
import { downloadCsv } from './use-report'

/** A report section with an optional CSV download. */
export function ReportCard({
  title,
  description,
  csv,
  action,
  children,
  className,
}: {
  title: string
  description?: string
  csv?: { filename: string; build: () => string } | null
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  const t = useTranslations('Reports')
  useExportTable(csv ? { title, build: csv.build } : null)
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {csv || action ? (
          <CardAction className="flex items-center gap-1">
            {action}
            {csv ? (
              <Button variant="ghost" size="sm" className="print:hidden" onClick={() => downloadCsv(csv.filename, csv.build())}>
                <Download className="mr-1.5 size-4" aria-hidden />
                {t('csv')}
              </Button>
            ) : null}
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

export function ReportSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  )
}

export function ReportError() {
  const t = useTranslations('Reports')
  return <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
}

/** A small number with a label that links to the list behind it. */
export function AttentionStat({
  label,
  value,
  href,
  onClick,
  tone = 'neutral',
}: {
  label: string
  value: number
  href?: string
  onClick?: () => void
  tone?: 'neutral' | 'warn'
}) {
  const body = (
    <>
      <span
        className={
          tone === 'warn' && value > 0
            ? 'text-2xl font-semibold tabular-nums text-status-serious'
            : 'text-2xl font-semibold tabular-nums text-foreground'
        }
      >
        {value.toLocaleString()}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </>
  )
  const cls = 'flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3'
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cls} text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
      >
        {body}
      </button>
    )
  }
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

/** "—" for numbers that can't be worked out (nothing to divide by). */
export const DASH = '—'

/** A number that opens the list behind it. */
export function DrillButton({ onClick, children, className }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${className ?? ''}`}
    >
      {children}
    </button>
  )
}
