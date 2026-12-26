import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const sent: { igsid: string; out: unknown }[] = []
let nextMid = 1

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('./server', () => ({
  loadIgAccountForWorkspace: vi.fn(async () => ({ status: 'connected', token: 'tok', account_id: 'acct-1' })),
}))
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  sendIgMessage: vi.fn(async (_t: string, igsid: string, out: unknown) => {
    sent.push({ igsid, out })
    return `mid-${nextMid++}`
  }),
}))

import { sendMessageToConversation, SendMessageError } from '@/lib/whatsapp/send-message'

/** Enough of a Supabase client for the send core: one conversation, captured writes. */
function fakeDb(opts: { insertConflict?: boolean } = {}) {
  const inserts: Record<string, unknown>[] = []
  const updates: { table: string; values: Record<string, unknown> }[] = []
  const conversation = {
    id: 'cv-1',
    channel: 'instagram',
    contact: { id: 'ct-1', phone: '', instagram_id: '1234567890' },
  }
  const chain = (table: string) => {
    const q: Record<string, unknown> = {}
    let mode: 'select' | 'insert' | 'update' = 'select'
    let payload: Record<string, unknown> = {}
    q.select = () => q
    q.eq = () => q
    q.insert = (v: Record<string, unknown>) => {
      mode = 'insert'
      payload = v
      inserts.push(v)
      return q
    }
    q.update = (v: Record<string, unknown>) => {
      mode = 'update'
      payload = v
      updates.push({ table, values: v })
      return q
    }
    q.single = async () => {
      if (table === 'conversations' && mode === 'select') return { data: conversation, error: null }
      if (mode === 'insert') {
        return opts.insertConflict
          ? { data: null, error: { code: '23505', message: 'duplicate' } }
          : { data: { id: `msg-${inserts.length}` }, error: null }
      }
      return { data: null, error: null }
    }
    q.maybeSingle = async () => ({ data: mode === 'update' ? { id: 'echo-row', ...payload } : null, error: null })
    q.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null })
    return q
  }
  return { db: { from: chain } as unknown as SupabaseClient, inserts, updates }
}

describe('sending in an Instagram conversation', () => {
  beforeEach(() => {
    sent.length = 0
    nextMid = 1
  })

  it('sends text through Instagram and stores it with the Instagram id', async () => {
    const { db, inserts } = fakeDb()
    const r = await sendMessageToConversation(db, 'acct-1', {
      conversationId: 'cv-1',
      messageType: 'text',
      contentText: 'Yes, in stock',
      senderId: 'user-1',
    })
    expect(sent).toEqual([{ igsid: '1234567890', out: { kind: 'text', text: 'Yes, in stock' } }])
    expect(inserts[0]).toMatchObject({ sender_type: 'agent', content_type: 'text', message_id: 'mid-1', sender_id: 'user-1' })
    expect(r).toEqual({ messageId: 'msg-1', whatsappMessageId: 'mid-1' })
  })

  it('sends a photo, then its caption as a second message', async () => {
    const { db, inserts } = fakeDb()
    await sendMessageToConversation(db, 'acct-1', {
      conversationId: 'cv-1',
      messageType: 'document',
      mediaUrl: 'https://cdn.example/price-list.pdf',
      contentText: 'Our price list',
    })
    expect(sent.map((s) => s.out)).toEqual([
      { kind: 'file', url: 'https://cdn.example/price-list.pdf' },
      { kind: 'text', text: 'Our price list' },
    ])
    expect(inserts.map((i) => i.content_type)).toEqual(['document', 'text'])
  })

  it('refuses templates and over-long text without calling Instagram', async () => {
    const { db } = fakeDb()
    await expect(
      sendMessageToConversation(db, 'acct-1', { conversationId: 'cv-1', messageType: 'template', templateName: 'promo' })
    ).rejects.toMatchObject({ code: 'instagram_unsupported', status: 400 })
    await expect(
      sendMessageToConversation(db, 'acct-1', { conversationId: 'cv-1', messageType: 'text', contentText: 'क'.repeat(400) })
    ).rejects.toBeInstanceOf(SendMessageError)
    expect(sent).toEqual([])
  })

  it('claims the echo row when Instagram\u2019s echo was saved first', async () => {
    const { db } = fakeDb({ insertConflict: true })
    const r = await sendMessageToConversation(db, 'acct-1', {
      conversationId: 'cv-1',
      messageType: 'text',
      contentText: 'Hi',
      senderId: 'user-1',
    })
    expect(r.messageId).toBe('echo-row')
  })
})
