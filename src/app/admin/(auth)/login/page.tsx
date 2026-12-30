import { redirect } from 'next/navigation'
import { getAdminGate } from '@/lib/admin/auth'
import { SignOutButton } from '../sign-out-button'
import { AdminLoginForm } from './login-form'
import { BRAND } from '@/lib/brand'

export const dynamic = 'force-dynamic'

export default async function AdminLoginPage() {
  const gate = await getAdminGate()
  if (gate.state === 'ok') redirect('/admin')
  if (gate.state === 'needs_setup') redirect('/admin/setup-2fa')
  if (gate.state === 'needs_verify') redirect('/admin/verify')

  if (gate.state === 'not_admin') {
    return (
      <div className="space-y-4 text-center">
        <h1 className="text-xl font-bold">This account is not on the admin team</h1>
        <p className="text-sm text-muted-foreground">
          You are signed in as <span className="font-medium text-foreground">{gate.email}</span>. Ask a super admin to
          add you, or sign out and use your admin account.
        </p>
        <SignOutButton label="Sign out and use another account" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1 text-center">
        <h1 className="text-xl font-bold">Sign in to {BRAND.name} admin</h1>
        <p className="text-sm text-muted-foreground">Use your {BRAND.name} account. You will confirm with your authenticator app next.</p>
      </div>
      <AdminLoginForm />
    </div>
  )
}
