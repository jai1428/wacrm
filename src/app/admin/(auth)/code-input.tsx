'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Six-digit code field for authenticator apps. */
export function CodeInput({
  value,
  onChange,
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  autoFocus?: boolean
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor="totp-code">6-digit code from your authenticator app</Label>
      <Input
        id="totp-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="text-center font-mono text-2xl tracking-[0.4em]"
        placeholder="000000"
      />
    </div>
  )
}
