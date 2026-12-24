import type { SupabaseClient } from '@supabase/supabase-js'

import { parseReferral, referralReceivedAt } from '@/lib/contacts/referral-source'

export interface RecordAdClickArgs {
  accountId: string
  contactId: string
  conversationId: string | null
  /** The `referral` object Meta attaches to the first message after an ad tap. */
  referral: unknown
  /** The message's Meta timestamp (seconds). */
  metaTimestamp: unknown
  isNewContact: boolean
}

/** The ad_clicks row for a referral, or null when it isn't from an ad or post. */
export function adClickRow(args: RecordAdClickArgs) {
  const r = parseReferral(args.referral)
  if (!r) return null
  return {
    account_id: args.accountId,
    contact_id: args.contactId,
    conversation_id: args.conversationId,
    source_type: r.source_type ?? null,
    source_id: r.source_id ?? null,
    headline: r.headline ?? null,
    body: r.body ?? null,
    source_url: r.source_url ?? null,
    media_type: r.media_type ?? null,
    thumbnail_url: r.thumbnail_url ?? r.image_url ?? null,
    ctwa_clid: r.ctwa_clid ?? null,
    is_new_contact: args.isNewContact,
    clicked_at: referralReceivedAt(args.metaTimestamp),
  }
}

/**
 * Logs one click-to-WhatsApp ad tap (roadmap #23). Best effort: a failure
 * is logged and never blocks the incoming message. Meta can resend the
 * same webhook, so a repeated click id is ignored.
 */
export async function recordAdClick(db: SupabaseClient, args: RecordAdClickArgs): Promise<void> {
  const row = adClickRow(args)
  if (!row) return
  try {
    const query = row.ctwa_clid
      ? db.from('ad_clicks').upsert(row, { onConflict: 'account_id,ctwa_clid', ignoreDuplicates: true })
      : db.from('ad_clicks').insert(row)
    const { error } = await query
    if (error) console.error('[webhook] ad click log failed:', error.message)
  } catch (err) {
    console.error('[webhook] ad click log threw:', err)
  }
}
