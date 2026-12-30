// Social insights: the latest Instagram posts and reels and Facebook Page
// posts with likes, comments and reach, plus how many commenters became
// chats in Metawox. Server only. Every Meta call is best effort: a metric
// Meta won't give (no permission, too old, not offered for that post) is
// left empty rather than failing the page.

import type { SupabaseClient } from '@supabase/supabase-js'

import { isBuyingIntent } from '@/lib/intent/intent'
import { call, igBase, igMe, type FetchLike } from '@/lib/instagram/api'
import { explainIgError } from '@/lib/instagram/api'
import { loadIgAccountForWorkspace } from '@/lib/instagram/server'
import { explainFbPageError, fbApiBase } from '@/lib/messenger/api'
import { listPagePosts } from '@/lib/messenger/comments-api'
import { loadPageForWorkspace } from '@/lib/messenger/server'

export interface SocialPost {
  id: string
  permalink: string | null
  caption: string | null
  thumbUrl: string | null
  /** Instagram: IMAGE, VIDEO, CAROUSEL_ALBUM, REELS; Facebook: POST. */
  type: string | null
  postedAt: string | null
  likes: number | null
  comments: number | null
  shares: number | null
  reach: number | null
  views: number | null
  /** People who commented (comments Metawox received). */
  commenters: number
  /** Of them, how many have a chat in Metawox. */
  chats: number
  /** Comments the AI tagged as buying intent (Intent Capture, #60). */
  intentComments: number
  /** People who came to WhatsApp from a {whatsapp_link} on this post. */
  whatsappLeads: number
}

export interface SocialChannel {
  connected: boolean
  name: string | null
  posts: SocialPost[]
  error: string | null
}

export interface SocialInsights {
  instagram: SocialChannel
  facebook: SocialChannel
  fetchedAt: string
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

/** Run tasks a few at a time. */
async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i])
      }
    })
  )
  return out
}

/** Sum of a metric from an insights response ({ data: [{ name, values: [{ value }] | total_value }] }). */
export function metricValue(body: unknown, name: string): number | null {
  const data = (body as { data?: { name?: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } }[] })?.data
  const row = data?.find((d) => d.name === name)
  if (!row) return null
  const raw = row.total_value?.value ?? row.values?.[0]?.value
  return typeof raw === 'number' ? raw : null
}

type RawIgMedia = {
  id?: string
  caption?: string
  media_type?: string
  media_product_type?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp?: string
  like_count?: number
  comments_count?: number
}

async function instagramPosts(token: string, fetchImpl: FetchLike): Promise<SocialPost[]> {
  const fields = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count'
  const body = await call<{ data?: RawIgMedia[] }>(
    `${igBase(token)}/${igMe(token)}/media?fields=${fields}&limit=24`,
    { headers: auth(token) },
    fetchImpl
  )
  const media = (body.data ?? []).filter((m) => m.id)
  return pool(media, 6, async (m) => {
    let reach: number | null = null
    let views: number | null = null
    for (const metrics of ['reach,views', 'reach']) {
      try {
        const ins = await call<unknown>(`${igBase(token)}/${m.id}/insights?metric=${metrics}`, { headers: auth(token) }, fetchImpl)
        reach = metricValue(ins, 'reach')
        views = metricValue(ins, 'views')
        break
      } catch {
        // Try fewer metrics, then give up on this post's insights.
      }
    }
    const isVideo = m.media_type === 'VIDEO'
    return {
      id: String(m.id),
      permalink: m.permalink ?? null,
      caption: m.caption ? m.caption.slice(0, 200) : null,
      thumbUrl: m.thumbnail_url ?? (isVideo ? null : (m.media_url ?? null)),
      type: m.media_product_type === 'REELS' ? 'REELS' : (m.media_type ?? null),
      postedAt: m.timestamp ?? null,
      likes: typeof m.like_count === 'number' ? m.like_count : null,
      comments: typeof m.comments_count === 'number' ? m.comments_count : null,
      shares: null,
      reach,
      views,
      commenters: 0,
      chats: 0,
      intentComments: 0,
      whatsappLeads: 0,
    }
  })
}

async function facebookPosts(token: string, pageId: string, fetchImpl: FetchLike): Promise<SocialPost[]> {
  const posts = await listPagePosts(token, pageId, 24, fetchImpl)
  return pool(posts, 6, async (p) => {
    let reach: number | null = null
    try {
      const ins = await call<unknown>(`${fbApiBase()}/${p.id}/insights?metric=post_impressions_unique`, { headers: auth(token) }, fetchImpl)
      reach = metricValue(ins, 'post_impressions_unique')
    } catch {
      // Needs read_insights; left empty without it.
    }
    return {
      id: p.id,
      permalink: p.permalink,
      caption: p.message,
      thumbUrl: p.thumbUrl,
      type: 'POST',
      postedAt: p.createdAt,
      likes: p.reactions ?? null,
      comments: p.comments ?? null,
      shares: p.shares ?? null,
      reach,
      views: null,
      commenters: 0,
      chats: 0,
      intentComments: 0,
      whatsappLeads: 0,
    }
  })
}

/** Fill commenters and chats from the comments Metawox has stored. */
async function addCommentStats(db: SupabaseClient, accountId: string, channel: 'instagram' | 'facebook', posts: SocialPost[]) {
  if (posts.length === 0) return
  const { data } = await db
    .from('instagram_comments')
    .select('media_id, from_id, conversation_id, intent')
    .eq('account_id', accountId)
    .eq('channel', channel)
    .in('media_id', posts.map((p) => p.id))
    .limit(5000)
  const people = new Map<string, Set<string>>()
  const withChat = new Map<string, Set<string>>()
  for (const r of data ?? []) {
    const mediaId = r.media_id as string
    if (!people.has(mediaId)) people.set(mediaId, new Set())
    people.get(mediaId)!.add(r.from_id as string)
    if (r.conversation_id) {
      if (!withChat.has(mediaId)) withChat.set(mediaId, new Set())
      withChat.get(mediaId)!.add(r.from_id as string)
    }
  }
  const intent = new Map<string, number>()
  for (const r of data ?? []) {
    if (isBuyingIntent(r.intent as string | null)) intent.set(r.media_id as string, (intent.get(r.media_id as string) ?? 0) + 1)
  }
  const { data: handoffs } = await db
    .from('social_handoffs')
    .select('media_id, whatsapp_contact_id')
    .eq('account_id', accountId)
    .eq('channel', channel)
    .in('media_id', posts.map((p) => p.id))
    .not('whatsapp_contact_id', 'is', null)
    .limit(5000)
  const leads = new Map<string, Set<string>>()
  for (const h of handoffs ?? []) {
    const mediaId = h.media_id as string
    if (!leads.has(mediaId)) leads.set(mediaId, new Set())
    leads.get(mediaId)!.add(h.whatsapp_contact_id as string)
  }
  for (const p of posts) {
    p.commenters = people.get(p.id)?.size ?? 0
    p.chats = withChat.get(p.id)?.size ?? 0
    p.intentComments = intent.get(p.id) ?? 0
    p.whatsappLeads = leads.get(p.id)?.size ?? 0
  }
}

// A short cache so switching tabs or reloading doesn't call Meta again.
const cache = new Map<string, { at: number; value: SocialInsights }>()
const TTL_MS = 10 * 60_000

export async function loadSocialInsights(
  db: SupabaseClient,
  accountId: string,
  opts: { refresh?: boolean; fetchImpl?: FetchLike } = {}
): Promise<SocialInsights> {
  const hit = cache.get(accountId)
  if (hit && !opts.refresh && Date.now() - hit.at < TTL_MS) return hit.value
  const fetchImpl = opts.fetchImpl ?? fetch

  const [ig, page] = await Promise.all([loadIgAccountForWorkspace(db, accountId), loadPageForWorkspace(db, accountId)])

  const instagram: SocialChannel = { connected: ig?.status === 'connected', name: ig?.username ?? null, posts: [], error: null }
  const facebook: SocialChannel = { connected: page?.status === 'connected', name: page?.name ?? null, posts: [], error: null }

  await Promise.all([
    (async () => {
      if (!ig || !instagram.connected) return
      try {
        instagram.posts = await instagramPosts(ig.token, fetchImpl)
        await addCommentStats(db, accountId, 'instagram', instagram.posts)
      } catch (err) {
        instagram.error = explainIgError(err)
      }
    })(),
    (async () => {
      if (!page || !facebook.connected) return
      try {
        facebook.posts = await facebookPosts(page.token, page.page_id, fetchImpl)
        await addCommentStats(db, accountId, 'facebook', facebook.posts)
      } catch (err) {
        facebook.error = explainFbPageError(err, 'read')
      }
    })(),
  ])

  const value = { instagram, facebook, fetchedAt: new Date().toISOString() }
  cache.set(accountId, { at: Date.now(), value })
  return value
}
