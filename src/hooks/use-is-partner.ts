'use client'

import { useEffect, useState } from 'react'

import { useAuth } from '@/hooks/use-auth'
import { createClient } from '@/lib/supabase/client'
import { hasMinRole } from '@/lib/auth/roles'

/**
 * True when the current workspace is an active partner (roadmap #37)
 * and the person is an owner or admin, so the sidebar shows Clients.
 * Read through RLS: members can see their own workspace's partner row.
 */
export function useIsPartner(): boolean {
  const { account, accountRole } = useAuth()
  const accountId = account?.id ?? null
  const allowed = !!accountRole && hasMinRole(accountRole, 'admin')
  const [state, setState] = useState<{ accountId: string | null; partner: boolean }>({ accountId: null, partner: false })

  useEffect(() => {
    if (!accountId || !allowed) return
    let cancelled = false
    void (async () => {
      const { data } = await createClient()
        .from('partners')
        .select('status')
        .eq('account_id', accountId)
        .maybeSingle()
      if (!cancelled) setState({ accountId, partner: data?.status === 'active' })
    })()
    return () => {
      cancelled = true
    }
  }, [accountId, allowed])

  return allowed && state.accountId === accountId && state.partner
}
