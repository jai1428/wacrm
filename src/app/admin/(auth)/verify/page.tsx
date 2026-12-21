import { redirect } from 'next/navigation'
import { getAdminGate } from '@/lib/admin/auth'
import { VerifyTwoFactor } from './verify-two-factor'

export const dynamic = 'force-dynamic'

export default async function VerifyTwoFactorPage() {
  const gate = await getAdminGate()
  if (gate.state === 'signed_out' || gate.state === 'not_admin') redirect('/admin/login')
  if (gate.state === 'needs_setup') redirect('/admin/setup-2fa')
  if (gate.state === 'ok') redirect('/admin')
  return <VerifyTwoFactor email={gate.email} />
}
