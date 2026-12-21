'use client'

import { useActionState, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import type { ActionResult } from './actions'

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>

/**
 * A form wired to a server action, showing the result message under
 * it. `confirm` asks before submitting destructive changes.
 */
export function ActionForm({
  action,
  children,
  className = '',
  confirm,
}: {
  action: Action
  children: ReactNode
  className?: string
  confirm?: string
}) {
  const [state, formAction] = useActionState(action, null)
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault()
      }}
    >
      {children}
      {state && (
        <p
          role={state.ok ? 'status' : 'alert'}
          className={`basis-full text-xs ${state.ok ? 'text-status-good' : 'text-destructive'}`}
        >
          {state.message}
        </p>
      )}
    </form>
  )
}

export function SubmitButton({ children, className }: { children: ReactNode; className: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? 'Saving…' : children}
    </button>
  )
}
