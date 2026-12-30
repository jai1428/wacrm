import type { Metadata } from 'next'
import { requireAdmin, ROLE_LABELS } from '@/lib/admin/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AdminNav } from './admin-nav'
import { BRAND } from '@/lib/brand'

export const metadata: Metadata = {
  title: { default: `${BRAND.name} admin`, template: `%s · ${BRAND.name} admin` },
  robots: { index: false, follow: false, nocache: true },
}

export const dynamic = 'force-dynamic'

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin()
  const db = supabaseAdmin()
  const [{ count }, { count: lowWallets }] = await Promise.all([
    db.from('subscriptions').select('account_id', { count: 'exact', head: true }).eq('status', 'past_due'),
    db
      .from('wallets')
      .select('account_id', { count: 'exact', head: true })
      .gte('alert_level', 90)
      .gt('cycle_base', 0),
  ])

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:flex-row">
      <AdminNav name={session.name} roleLabel={ROLE_LABELS[session.role]} pastDue={count ?? 0} lowWallets={lowWallets ?? 0} />
      <main className="min-w-0 flex-1 space-y-6 p-5 sm:p-8">{children}</main>
    </div>
  )
}
