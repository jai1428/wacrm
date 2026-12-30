'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { CodeInput } from '../code-input'
import { SignOutButton } from '../sign-out-button'
import { BRAND } from '@/lib/brand'

export function VerifyTwoFactor({ email }: { email: string }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (code.length !== 6) return
    setBusy(true)
    setError(null)
    const supabase = createClient()
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
    const factor = factors?.totp.find((f) => f.status === 'verified')
    if (listError || !factor) {
      setError('No authenticator is set up on this account. Sign out and sign in again to set one up.')
      setBusy(false)
      return
    }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
    if (error) {
      setError('That code did not match. Use the newest code in your authenticator app.')
      setBusy(false)
      setCode('')
      return
    }
    window.location.href = '/admin'
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1 text-center">
        <h1 className="text-xl font-bold">Enter your 2-step code</h1>
        <p className="text-sm text-muted-foreground">
          Open your authenticator app and enter the code for {BRAND.name} Admin ({email}).
        </p>
      </div>
      <form onSubmit={onSubmit} className="space-y-4">
        <CodeInput value={code} onChange={setCode} autoFocus />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={code.length !== 6 || busy}>
          {busy ? 'Checking…' : 'Verify and open admin'}
        </Button>
      </form>
      <div className="space-y-2 text-center text-xs text-muted-foreground">
        <p>Lost your phone? Ask another super admin to reset your 2-step verification.</p>
        <SignOutButton />
      </div>
    </div>
  )
}
