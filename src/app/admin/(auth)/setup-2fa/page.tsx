import { redirect } from 'next/navigation'
import { getAdminGate } from '@/lib/admin/auth'
import { SetupTwoFactor } from './setup-two-factor'

export const dynamic = 'force-dynamic'

export default async function SetupTwoFactorPage() {
  const gate = await getAdminGate()
  if (gate.state === 'signed_out' || gate.state === 'not_admin') redirect('/admin/login')
  if (gate.state === 'needs_verify') redirect('/admin/verify')
  if (gate.state === 'ok') redirect('/admin')
  return <SetupTwoFactor email={gate.email} />
}
