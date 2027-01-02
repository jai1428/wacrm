'use client'

import { useState, type FormEvent } from 'react'
import { CheckCircle2, Download, Loader2, XCircle } from 'lucide-react'

import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

type State = 'open' | 'accepted' | 'declined' | 'expired' | 'replaced'

const MESSAGES: Record<Exclude<State, 'open'>, string> = {
  accepted: 'You accepted this quotation. Thank you! The team will be in touch.',
  declined: 'You declined this quotation.',
  expired: 'This quotation has expired. Message the business for an updated one.',
  replaced: 'This quotation has been replaced by a newer version. Check your WhatsApp for the latest one.',
}

/** Accept or decline, and download the PDF. */
export function RespondForm({ token, state: initial, respondedName, business }: { token: string; state: State; respondedName: string | null; respondedAt: string | null; business: string | null; phone: string | null }) {
  const [state, setState] = useState<State>(initial)
  const [mode, setMode] = useState<'accept' | 'decline' | null>(null)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!mode) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/quotes/public/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: mode, name, note }),
      })
      const body = (await res.json().catch(() => ({}))) as { status?: 'accepted' | 'declined'; code?: string; error?: string }
      if (res.ok && body.status) setState(body.status)
      else if (body.code === 'expired') setState('expired')
      else if (body.code === 'answered') setError('This quotation has already been answered. Refresh the page to see the latest.')
      else if (body.code === 'name_required') setError('Enter your name to accept.')
      else setError('Something went wrong. Try again.')
    } catch {
      setError('Something went wrong. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const pdf = (
    <a href={`/api/quotes/public/${encodeURIComponent(token)}/pdf`} className={buttonVariants({ variant: 'outline' })}>
      <Download className="mr-1.5 size-4" aria-hidden />
      Download PDF
    </a>
  )

  if (state !== 'open') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-5">
        <p className="flex items-center gap-2 text-sm">
          {state === 'accepted' ? <CheckCircle2 className="size-5 text-status-good" aria-hidden /> : state === 'declined' ? <XCircle className="size-5 text-muted-foreground" aria-hidden /> : null}
          {MESSAGES[state]}
          {state === 'accepted' && respondedName ? ` (${respondedName})` : ''}
        </p>
        {pdf}
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-background p-5">
      {!mode ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{business ? `Happy with this quotation from ${business}?` : 'Happy with this quotation?'}</p>
          <div className="flex flex-wrap gap-2">
            {pdf}
            <Button variant="outline" onClick={() => setMode('decline')}>
              Decline
            </Button>
            <Button onClick={() => setMode('accept')}>Accept quotation</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="font-medium">{mode === 'accept' ? 'Accept this quotation' : 'Decline this quotation'}</p>
          {mode === 'accept' ? (
            <div className="space-y-1.5">
              <label htmlFor="q-name" className="text-sm font-medium">
                Your name
              </label>
              <Input id="q-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus autoComplete="name" />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label htmlFor="q-note" className="text-sm font-medium">
              {mode === 'accept' ? 'Anything the team should know? (optional)' : 'What would you like changed? (optional)'}
            </label>
            <Textarea id="q-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || (mode === 'accept' && !name.trim())} variant={mode === 'decline' ? 'outline' : 'default'}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden /> : null}
              {mode === 'accept' ? 'Accept quotation' : 'Decline quotation'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setMode(null)} disabled={busy}>
              Back
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
