import type { ReactNode } from 'react'
import { STATUS_LABELS, type SubscriptionStatus } from '@/lib/admin/data'

/** Small building blocks shared by the admin screens. */

export function PageHeader({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold leading-8">{title}</h1>
        {lead && <p className="mt-1 text-sm text-muted-foreground">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Panel({
  title,
  aside,
  children,
  className = '',
  tone = 'default',
}: {
  title?: string
  aside?: ReactNode
  children: ReactNode
  className?: string
  tone?: 'default' | 'danger'
}) {
  return (
    <section
      className={`flex flex-col gap-3 rounded-[10px] border bg-card p-5 ${tone === 'danger' ? 'border-destructive/40' : 'border-border'} ${className}`}
    >
      {(title || aside) && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {title && (
            <h2 className={`text-lg font-semibold leading-[26px] ${tone === 'danger' ? 'text-destructive' : ''}`}>{title}</h2>
          )}
          {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Kpi({ label, value, note, tone = 'muted' }: { label: string; value: string; note?: string; tone?: Tone }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] border border-border bg-card p-4">
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      <span className="text-[28px] font-extrabold leading-9 tracking-tight">{value}</span>
      {note && <span className={`text-xs ${TONE_TEXT[tone]}`}>{note}</span>}
    </div>
  )
}

export type Tone = 'good' | 'warning' | 'critical' | 'info' | 'muted'

const TONE_TEXT: Record<Tone, string> = {
  good: 'text-status-good',
  warning: 'text-status-warning',
  critical: 'text-status-critical',
  info: 'text-primary',
  muted: 'text-muted-foreground',
}

const TONE_PILL: Record<Tone, string> = {
  good: 'bg-status-good/12 text-status-good',
  warning: 'bg-status-warning/15 text-status-warning',
  critical: 'bg-status-critical/12 text-status-critical',
  info: 'bg-primary/10 text-primary',
  muted: 'bg-muted text-muted-foreground',
}

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_PILL[tone]}`}>
      {children}
    </span>
  )
}

export const STATUS_TONE: Record<SubscriptionStatus, Tone> = {
  trialing: 'info',
  active: 'good',
  past_due: 'critical',
  suspended: 'muted',
  cancelled: 'muted',
}

export function StatusPill({ status }: { status: SubscriptionStatus | null | undefined }) {
  if (!status) return <Pill tone="muted">No subscription</Pill>
  return <Pill tone={STATUS_TONE[status]}>{STATUS_LABELS[status]}</Pill>
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>
}

export function Th({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <th className={`px-3 py-2.5 text-left text-[13px] font-medium text-muted-foreground ${className}`}>{children}</th>
}

export function Td({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return <td className={`px-3 py-3 align-top text-[13px] ${className}`}>{children}</td>
}

export const buttonClass =
  'inline-flex h-9 items-center justify-center rounded-[10px] border border-border bg-card px-3.5 text-[13px] font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

export const primaryButtonClass =
  'inline-flex h-9 items-center justify-center rounded-[10px] bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50'

export const dangerButtonClass =
  'inline-flex h-9 items-center justify-center rounded-[10px] border border-destructive bg-card px-3.5 text-[13px] font-semibold text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

export const inputClass =
  'h-9 rounded-[10px] border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
