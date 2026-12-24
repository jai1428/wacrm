import type { SupabaseClient } from '@supabase/supabase-js'
import { storagePathsFor } from './media-paths'

/**
 * Hourly privacy job (roadmap #38):
 *   1. workspaces whose deletion date has passed are removed: files,
 *      data (ON DELETE CASCADE from accounts) and member logins;
 *   2. retention: chat messages and media files older than each
 *      workspace's chosen period are deleted.
 * Work is done in batches within a time budget; whatever is left is
 * picked up by the next run.
 */

const BUCKETS = ['chat-media', 'flow-media'] as const

export interface PrivacyJobResult {
  workspacesDeleted: number
  messagesDeleted: number
  filesDeleted: number
  unfinished: boolean
}

async function removeFiles(db: SupabaseClient, bucket: string, paths: string[]): Promise<number> {
  let n = 0
  for (let i = 0; i < paths.length; i += 100) {
    const { data, error } = await db.storage.from(bucket).remove(paths.slice(i, i + 100))
    if (error) throw new Error(`storage remove: ${error.message}`)
    n += data?.length ?? 0
  }
  return n
}

/** Remove a workspace's files older than `before` (or all), batch by batch. Returns [files, finished]. */
async function purgeFiles(
  db: SupabaseClient,
  accountId: string,
  bucket: string,
  before: string | null,
  deadline: number,
  onBatch?: (paths: string[]) => Promise<void>,
): Promise<[number, boolean]> {
  let total = 0
  while (Date.now() < deadline) {
    const { data, error } = await db.rpc('privacy_storage_objects', {
      p_account: accountId,
      p_bucket: bucket,
      p_before: before,
      p_limit: 500,
    })
    if (error) throw new Error(`list objects: ${error.message}`)
    const names = ((data ?? []) as { name: string }[]).map((r) => r.name)
    if (names.length === 0) return [total, true]
    total += await removeFiles(db, bucket, names)
    await onBatch?.(names)
    if (names.length < 500) return [total, true]
  }
  return [total, false]
}

export async function purgeWorkspace(db: SupabaseClient, accountId: string, deadline: number): Promise<{ done: boolean; files: number }> {
  let files = 0
  for (const bucket of BUCKETS) {
    const [n, finished] = await purgeFiles(db, accountId, bucket, null, deadline)
    files += n
    if (!finished) return { done: false, files }
  }

  const { data: members } = await db.from('profiles').select('user_id').eq('account_id', accountId)
  const userIds = ((members ?? []) as { user_id: string }[]).map((m) => m.user_id)
  const { data: admins } = userIds.length
    ? await db.from('platform_admins').select('user_id').in('user_id', userIds)
    : { data: [] }
  const keep = new Set(((admins ?? []) as { user_id: string }[]).map((a) => a.user_id))

  const { error } = await db.from('accounts').delete().eq('id', accountId)
  if (error) throw new Error(`delete account: ${error.message}`)

  for (const id of userIds) {
    // Platform admins keep their login (the admin panel needs it).
    if (keep.has(id)) continue
    const { data: avatars } = await db.storage.from('avatars').list(id, { limit: 100 })
    if (avatars?.length) await db.storage.from('avatars').remove(avatars.map((a) => `${id}/${a.name}`))
    const { error: userError } = await db.auth.admin.deleteUser(id)
    if (userError) console.error('[privacy] could not delete login', id, userError.message)
  }
  return { done: true, files }
}

interface RetentionRow {
  account_id: string
  message_retention_days: number | null
  media_retention_days: number | null
}

export async function applyRetention(db: SupabaseClient, row: RetentionRow, deadline: number): Promise<{ messages: number; files: number; done: boolean }> {
  let messages = 0
  let files = 0

  if (row.media_retention_days) {
    const before = new Date(Date.now() - row.media_retention_days * 86_400_000).toISOString()
    const [n, finished] = await purgeFiles(db, row.account_id, 'chat-media', before, deadline, async (names) => {
      const urls = names.map((name) => `/api/media/chat-media/${name.split('/').map(encodeURIComponent).join('/')}`)
      const raw = names.map((name) => `/api/media/chat-media/${name}`)
      await db.rpc('privacy_clear_media_urls', { p_urls: [...new Set([...urls, ...raw])] })
    })
    files += n
    if (!finished) return { messages, files, done: false }
  }

  if (row.message_retention_days) {
    while (Date.now() < deadline) {
      const { data, error } = await db.rpc('privacy_purge_messages', {
        p_account: row.account_id,
        p_days: row.message_retention_days,
        p_limit: 2000,
      })
      if (error) throw new Error(`purge messages: ${error.message}`)
      const res = (Array.isArray(data) ? data[0] : data) as { deleted: number; media: string[] | null } | null
      const deleted = res?.deleted ?? 0
      messages += deleted
      for (const [bucket, paths] of storagePathsFor(res?.media ?? [], row.account_id)) {
        files += await removeFiles(db, bucket, paths)
      }
      if (deleted < 2000) return { messages, files, done: true }
    }
    return { messages, files, done: false }
  }
  return { messages, files, done: true }
}

export async function runPrivacyJob(db: SupabaseClient, deadline: number): Promise<PrivacyJobResult> {
  const result: PrivacyJobResult = { workspacesDeleted: 0, messagesDeleted: 0, filesDeleted: 0, unfinished: false }

  const { data: due, error: dueError } = await db
    .from('account_security')
    .select('account_id')
    .lte('deletion_scheduled_for', new Date().toISOString())
    .limit(10)
  if (dueError) throw new Error(dueError.message)
  for (const { account_id } of (due ?? []) as { account_id: string }[]) {
    if (Date.now() > deadline) return { ...result, unfinished: true }
    const r = await purgeWorkspace(db, account_id, deadline)
    result.filesDeleted += r.files
    if (r.done) result.workspacesDeleted++
    else return { ...result, unfinished: true }
  }

  const { data: rows, error } = await db
    .from('account_security')
    .select('account_id, message_retention_days, media_retention_days')
    .or('message_retention_days.not.is.null,media_retention_days.not.is.null')
    .is('deletion_scheduled_for', null)
    .limit(500)
  if (error) throw new Error(error.message)
  for (const row of (rows ?? []) as RetentionRow[]) {
    if (Date.now() > deadline) return { ...result, unfinished: true }
    const r = await applyRetention(db, row, deadline)
    result.messagesDeleted += r.messages
    result.filesDeleted += r.files
    if (!r.done) result.unfinished = true
  }
  return result
}
