'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

import { useAuth } from '@/hooks/use-auth'

/**
 * Whether the workspace has an Instagram account, and how many comments
 * are still open, for the sidebar's Comments item (roadmap #35).
 * Re-checked when the page changes.
 */
export function useInstagramComments(): { show: boolean; open: number } {
  const { account } = useAuth()
  const accountId = account?.id ?? null
  const pathname = usePathname()
  const [state, setState] = useState<{ accountId: string | null; show: boolean; open: number }>({ accountId: null, show: false, open: 0 })

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    void (async () => {
      const res = await fetch('/api/instagram/comments?summary=1').catch(() => null)
      if (!res?.ok || cancelled) return
      const body = (await res.json()) as { hasAccount?: boolean; open?: number }
      if (!cancelled) setState({ accountId, show: !!body.hasAccount, open: body.open ?? 0 })
    })()
    return () => {
      cancelled = true
    }
  }, [accountId, pathname])

  return state.accountId === accountId ? { show: state.show, open: state.open } : { show: false, open: 0 }
}
