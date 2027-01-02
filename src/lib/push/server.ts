import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt, encrypt } from '@/lib/whatsapp/encryption'

import { generateVapidKeys, sendPush, type VapidKeys } from './webpush'
import { BRAND, brandText } from '@/lib/brand'

export const PUSH_SUBJECT = `mailto:${BRAND.supportEmail}`

let cached: VapidKeys | null = null

/** The server's VAPID keys, made and saved the first time they're needed. */
export async function pushKeys(db: SupabaseClient): Promise<VapidKeys> {
  if (cached) return cached
  const read = async () => {
    const { data } = await db.from('push_keys').select('public_key, private_enc').eq('id', 1).maybeSingle()
    return data ? { publicKey: data.public_key as string, privateJwk: decrypt(data.private_enc as string) } : null
  }
  let keys = await read()
  if (!keys) {
    const fresh = generateVapidKeys()
    // Two servers may race here; the first insert wins and both read it back.
    await db.from('push_keys').upsert({ id: 1, public_key: fresh.publicKey, private_enc: encrypt(fresh.privateJwk) }, { onConflict: 'id', ignoreDuplicates: true })
    keys = await read()
  }
  if (!keys) throw new Error('Push keys are not available.')
  cached = keys
  return keys
}

export interface PushMessage {
  title: string
  body: string
  /** Opened when the notification is tapped. Always a path on this site. */
  url: string
  /** Same tag replaces the earlier notification on the device. */
  tag: string
}

/** Sends a push to every device of one teammate; forgets dead devices. */
export async function pushToUser(db: SupabaseClient, userId: string, msg: PushMessage, opts: { messagesOnly?: boolean } = {}): Promise<number> {
  let q = db.from('push_subscriptions').select('id, endpoint, p256dh, auth_key, failure_count').eq('user_id', userId)
  if (opts.messagesOnly) q = q.eq('new_messages', true)
  const { data } = await q
  const subs = (data ?? []) as { id: string; endpoint: string; p256dh: string; auth_key: string; failure_count: number }[]
  if (!subs.length) return 0
  const keys = await pushKeys(db)
  let sent = 0
  await Promise.all(
    subs.map(async (s) => {
      const outcome = await sendPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_key }, msg, keys, PUSH_SUBJECT)
      if (outcome === 'sent') {
        sent++
        await db.from('push_subscriptions').update({ failure_count: 0, last_success_at: new Date().toISOString() }).eq('id', s.id)
      } else if (outcome === 'gone' || s.failure_count >= 9) {
        await db.from('push_subscriptions').delete().eq('id', s.id)
      } else {
        await db.from('push_subscriptions').update({ failure_count: s.failure_count + 1 }).eq('id', s.id)
      }
    }),
  )
  return sent
}

const MEDIA_LABEL: Record<string, string> = {
  image: 'Photo',
  video: 'Video',
  audio: 'Voice message',
  document: 'Document',
  location: 'Location',
  template: 'Template',
  sticker: 'Sticker',
}

/** Short body for a push about a message. */
export function messagePreview(contentType: string, text: string | null): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  if (t) return t.length > 120 ? `${t.slice(0, 117)}…` : t
  return MEDIA_LABEL[contentType] ?? 'New message'
}

/** Delivers the push for a new notification or customer message. */
export async function deliverPush(db: SupabaseClient, kind: 'notification' | 'message', id: string): Promise<number> {
  if (kind === 'notification') {
    const { data: n } = await db.from('notifications').select('user_id, type, title, body, conversation_id, contact_id, created_at').eq('id', id).maybeSingle()
    if (!n) return 0
    // A late retry of an old notification is noise.
    if (Date.now() - Date.parse(n.created_at as string) > 30 * 60_000) return 0
    return pushToUser(db, n.user_id as string, {
      title: brandText(String(n.title ?? BRAND.name)).slice(0, 100),
      body: brandText(String(n.body ?? '')).slice(0, 200),
      url: n.conversation_id
          ? `/inbox?c=${n.conversation_id}`
          : n.type === 'report_digest'
            ? '/reports'
            : n.type === 'advisor'
              ? '/reports?tab=advisor'
            : n.type === 'quote'
              ? '/quotes'
            : n.type === 'ab_test' || n.type === 'broadcast_paused'
              ? '/broadcasts'
            : n.type === 'lead_assigned' && n.contact_id
              ? `/contacts?contact=${n.contact_id}`
              : '/notifications',
      tag: `n-${id}`,
    })
  }
  const { data: m } = await db
    .from('messages')
    .select('conversation_id, sender_type, content_type, content_text, created_at, conversations(assigned_agent_id, contacts(name, phone))')
    .eq('id', id)
    .maybeSingle()
  if (!m || m.sender_type !== 'customer') return 0
  if (Date.now() - Date.parse(m.created_at as string) > 10 * 60_000) return 0
  const conv = m.conversations as unknown as { assigned_agent_id: string | null; contacts: { name: string | null; phone: string | null } | null } | null
  if (!conv?.assigned_agent_id) return 0
  const who = conv.contacts?.name || conv.contacts?.phone || 'Customer'
  return pushToUser(
    db,
    conv.assigned_agent_id,
    {
      title: String(who).slice(0, 100),
      body: messagePreview(m.content_type as string, m.content_text as string | null),
      url: `/inbox?c=${m.conversation_id}`,
      // One notification per chat on the device, updated as messages arrive.
      tag: `c-${m.conversation_id}`,
    },
    { messagesOnly: true },
  )
}
