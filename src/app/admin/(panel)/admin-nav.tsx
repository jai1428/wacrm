'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import {
  Activity,
  Users,
  CreditCard,
  ListPlus,
  MessageCircle,
  Megaphone,
  Shield,
  Menu,
  X,
  type LucideIcon,
} from 'lucide-react'
import { BrandTile } from '@/components/layout/brand-logo'
import { createClient } from '@/lib/supabase/client'

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  badge?: number
}

export function AdminNav({
  name,
  roleLabel,
  pastDue,
  lowWallets = 0,
}: {
  name: string
  roleLabel: string
  pastDue: number
  /** Wallets at 90% used or empty; shown on Overview. */
  lowWallets?: number
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const items: NavItem[] = [
    { href: '/admin', label: 'Overview', icon: Activity, badge: lowWallets },
    { href: '/admin/customers', label: 'Customers', icon: Users },
    { href: '/admin/billing', label: 'Subscriptions and payments', icon: CreditCard, badge: pastDue },
    { href: '/admin/plans', label: 'Plans and limits', icon: ListPlus },
    { href: '/admin/whatsapp', label: 'WhatsApp health', icon: MessageCircle },
    { href: '/admin/announcements', label: 'Announcements', icon: Megaphone },
    { href: '/admin/team', label: 'Admin team and settings', icon: Shield },
  ]
  const isActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href))
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <aside className="w-full shrink-0 border-b border-border bg-card lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between gap-3 px-5 py-4 lg:pb-2 lg:pt-5">
        <Link href="/admin" className="flex items-center gap-2.5">
          <BrandTile size={34} />
          <span className="flex flex-col">
            <span className="text-base font-bold leading-5">
              <span className="text-brand-blue">Meta</span>
              <span className="text-brand-green">wox</span>
            </span>
            <span className="text-xs text-muted-foreground">Admin</span>
          </span>
        </Link>
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border lg:hidden"
          aria-expanded={open}
          aria-controls="admin-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>
      <nav
        id="admin-nav"
        aria-label="Admin"
        className={`${open ? 'flex' : 'hidden'} flex-col gap-0.5 px-3 pb-4 lg:flex lg:pt-4`}
      >
        {items.map((it) => {
          const active = isActive(it.href)
          const Icon = it.icon
          return (
            <Link
              key={it.href}
              href={it.href}
              onClick={() => setOpen(false)}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm ${
                active ? 'bg-primary/10 font-semibold text-primary' : 'font-medium text-foreground hover:bg-muted'
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="flex-1">{it.label}</span>
              {!!it.badge && (
                <span className="rounded-full bg-status-critical/12 px-2 py-0.5 text-[11px] font-semibold text-status-critical">
                  {it.badge}
                  <span className="sr-only"> need attention</span>
                </span>
              )}
            </Link>
          )
        })}
      </nav>
      <div className={`${open ? 'flex' : 'hidden'} mt-auto flex-col gap-3 border-t border-border px-5 py-4 lg:flex`}>
        <Link href="/dashboard" className="text-[13px] font-medium text-primary hover:underline">
          Back to my workspace
        </Link>
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
            {initials || 'A'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold">{name}</p>
            <p className="text-xs text-muted-foreground">{roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await createClient().auth.signOut()
              window.location.href = '/admin/login'
            }}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Sign out
          </button>
        </div>
      </div>
    </aside>
  )
}
