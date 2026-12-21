import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'

/**
 * Platform admin access for metawox.com/admin.
 *
 * Every admin page and server action goes through requireAdmin(),
 * which checks three things on every request:
 *   1. a signed-in Supabase user,
 *   2. a row in platform_admins for that user,
 *   3. the session is AAL2: the user passed 2-step verification
 *      (TOTP from an authenticator app) in this session.
 */

export type AdminRole = 'super_admin' | 'support' | 'finance'

export type AdminPermission =
  | 'view'
  | 'notes'
  | 'manage_customers'
  | 'billing'
  | 'announce'
  | 'manage_plans'
  | 'manage_team'

const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<AdminPermission>> = {
  super_admin: new Set<AdminPermission>([
    'view', 'notes', 'manage_customers', 'billing', 'announce', 'manage_plans', 'manage_team',
  ]),
  support: new Set<AdminPermission>(['view', 'notes', 'announce']),
  finance: new Set<AdminPermission>(['view', 'notes', 'billing']),
}

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super admin',
  support: 'Support',
  finance: 'Finance',
}

export function isAdminRole(value: unknown): value is AdminRole {
  return value === 'super_admin' || value === 'support' || value === 'finance'
}

export function can(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role].has(permission)
}

export interface AdminSession {
  user: User
  role: AdminRole
  name: string
  email: string
}

export type AdminGate =
  | { state: 'signed_out' }
  | { state: 'not_admin'; email: string }
  | { state: 'needs_setup'; email: string }
  | { state: 'needs_verify'; email: string }
  | { state: 'ok'; session: AdminSession }

/** Works out where a visitor stands, without redirecting. */
export async function getAdminGate(): Promise<AdminGate> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { state: 'signed_out' }

  const email = user.email ?? ''
  const db = supabaseAdmin()
  const { data: adminRow } = await db
    .from('platform_admins')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!adminRow || !isAdminRole(adminRow.role)) return { state: 'not_admin', email }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel !== 'aal2') {
    // nextLevel is aal2 only when the user already has a verified factor.
    return aal?.nextLevel === 'aal2'
      ? { state: 'needs_verify', email }
      : { state: 'needs_setup', email }
  }

  const { data: profile } = await db
    .from('profiles')
    .select('full_name')
    .eq('user_id', user.id)
    .maybeSingle()

  return {
    state: 'ok',
    session: { user, role: adminRow.role, name: profile?.full_name || email, email },
  }
}

const GATE_REDIRECTS: Record<Exclude<AdminGate['state'], 'ok'>, string> = {
  signed_out: '/admin/login',
  not_admin: '/admin/login?error=not_admin',
  needs_setup: '/admin/setup-2fa',
  needs_verify: '/admin/verify',
}

/**
 * Use at the top of every admin page and server action. Redirects
 * anyone who is not a fully verified admin, and anyone whose role
 * lacks the permission.
 */
export async function requireAdmin(permission: AdminPermission = 'view'): Promise<AdminSession> {
  const gate = await getAdminGate()
  if (gate.state !== 'ok') redirect(GATE_REDIRECTS[gate.state])
  if (!can(gate.session.role, permission)) redirect('/admin?error=forbidden')
  return gate.session
}

/** Writes one entry to the append-only audit log. */
export async function audit(
  session: AdminSession,
  action: string,
  targetAccountId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabaseAdmin().from('admin_audit_log').insert({
    actor_id: session.user.id,
    actor_name: session.name,
    action,
    target_account_id: targetAccountId,
    details,
  })
  if (error) console.error('[admin audit] insert failed:', error.message)
}
