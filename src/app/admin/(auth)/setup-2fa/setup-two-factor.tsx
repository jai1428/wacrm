'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { CodeInput } from '../code-input'
import { SignOutButton } from '../sign-out-button'

interface Enrollment {
  factorId: string
  qr: string
  secret: string
}

export function SetupTwoFactor({ email }: { email: string }) {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      const supabase = createClient()
      // Clear any half-finished setup from an earlier visit.
      const { data: factors } = await supabase.auth.mfa.listFactors()
      for (const f of factors?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: f.id })
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Metawox admin ${new Date().toISOString().slice(0, 10)}`,
        issuer: 'Metawox Admin',
      })
      if (error || !data) {
        setError(error?.message ?? 'Could not start 2-step setup. Reload the page to try again.')
        return
      }
      setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    })()
  }, [])

  async function onVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!enrollment || code.length !== 6) return
    setBusy(true)
    setError(null)
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code })
    if (error) {
      setError('That code did not match. Check the time on your phone and try the newest code.')
      setBusy(false)
      setCode('')
      return
    }
    window.location.href = '/admin'
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1 text-center">
        <h1 className="text-xl font-bold">Turn on 2-step verification</h1>
        <p className="text-sm text-muted-foreground">
          The admin panel needs a code from an authenticator app every time you sign in, for {email}.
        </p>
      </div>

      <ol className="space-y-5 text-sm">
        <li className="space-y-1">
          <p className="font-semibold">1. Install an authenticator app</p>
          <p className="text-muted-foreground">Google Authenticator, Microsoft Authenticator or Authy on your phone.</p>
        </li>
        <li className="space-y-3">
          <p className="font-semibold">2. Scan this QR code with the app</p>
          <div className="flex justify-center">
            {enrollment ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={enrollment.qr}
                alt="QR code to add Metawox Admin to your authenticator app"
                width={200}
                height={200}
                className="rounded-lg border border-border bg-white p-2"
              />
            ) : (
              <div className="flex h-[200px] w-[200px] items-center justify-center rounded-lg border border-border text-xs text-muted-foreground">
                {error ? 'Setup did not start' : 'Preparing your QR code…'}
              </div>
            )}
          </div>
          {enrollment && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => setShowSecret((s) => !s)}
                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                {showSecret ? 'Hide setup key' : "Can't scan? Enter a setup key instead"}
              </button>
              {showSecret && (
                <p className="mt-2 break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">{enrollment.secret}</p>
              )}
            </div>
          )}
        </li>
        <li className="space-y-3">
          <p className="font-semibold">3. Enter the code the app shows</p>
          <form onSubmit={onVerify} className="space-y-4">
            <CodeInput value={code} onChange={setCode} />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={!enrollment || code.length !== 6 || busy}>
              {busy ? 'Checking…' : 'Turn on and continue'}
            </Button>
          </form>
        </li>
      </ol>
      <div className="text-center">
        <SignOutButton />
      </div>
    </div>
  )
}
