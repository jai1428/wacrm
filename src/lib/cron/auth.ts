import { timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export type CronAuth = 'ok' | 'unconfigured' | 'denied'

function same(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/**
 * Who may run the cron endpoints:
 *  - the Supabase scheduler (migration 078), which sends `x-cron-token`
 *    with a random token that lives only in the database, or
 *  - any other pinger with `x-cron-secret` = AUTOMATION_CRON_SECRET.
 */
export async function authorizeCron(request: Request, db: SupabaseClient): Promise<CronAuth> {
  const token = request.headers.get('x-cron-token')
  if (token) {
    const { data, error } = await db.from('cron_tokens').select('token').eq('name', 'scheduler').maybeSingle()
    if (error || !data?.token) return 'denied'
    return same(token, data.token as string) ? 'ok' : 'denied'
  }
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) return 'unconfigured'
  return same(request.headers.get('x-cron-secret') ?? '', expected) ? 'ok' : 'denied'
}
