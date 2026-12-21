'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export function SignOutButton({ label = 'Sign out' }: { label?: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await createClient().auth.signOut()
        window.location.href = '/admin/login'
      }}
      className="text-sm font-medium text-primary underline-offset-4 hover:underline disabled:opacity-60"
    >
      {busy ? 'Signing out…' : label}
    </button>
  )
}
