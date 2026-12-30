import type { Metadata } from 'next'
import { BrandLockup } from '@/components/layout/brand-logo'
import { BRAND } from '@/lib/brand'

export const metadata: Metadata = {
  title: { absolute: `${BRAND.name} admin` },
  robots: { index: false, follow: false, nocache: true },
}

/** Centered card for admin sign-in and 2-step verification. */
export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-2">
        <BrandLockup size={36} />
        <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">Admin</span>
      </div>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">{children}</div>
      <p className="mt-6 max-w-md text-center text-xs text-muted-foreground">
        For the {BRAND.name} team only. Every change made here is recorded.
      </p>
    </div>
  )
}
