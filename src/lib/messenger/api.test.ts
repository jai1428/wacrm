import { describe, expect, it } from 'vitest'
import { fetchPageProfile, pageIdFromDebug, resolvePageAccess, subscribePage } from './api'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('pageIdFromDebug', () => {
  it('reads profile_id, then pages_* target ids', () => {
    expect(pageIdFromDebug({ data: { profile_id: '769526139583285' } })).toBe('769526139583285')
    expect(
      pageIdFromDebug({ data: { granular_scopes: [{ scope: 'pages_messaging', target_ids: ['769526139583285'] }] } })
    ).toBe('769526139583285')
    expect(pageIdFromDebug({ data: {} })).toBeNull()
  })
})

describe('fetchPageProfile', () => {
  it('falls back to the token when the Page profile needs pages_read_engagement', async () => {
    process.env.META_APP_SECRET = 'secret'
    const calls: string[] = []
    const fetchImpl = (async (url: string) => {
      calls.push(String(url))
      if (String(url).includes('/me?fields=id,name,picture')) {
        return json({ error: { message: 'requires pages_read_engagement', code: 100 } }, 400)
      }
      if (String(url).endsWith('/app')) return json({ id: '1938952150596538' })
      if (String(url).includes('/debug_token')) return json({ data: { is_valid: true, profile_id: '769526139583285' } })
      return json({}, 404)
    }) as typeof fetch
    await expect(fetchPageProfile('EAAtoken', fetchImpl)).resolves.toEqual({
      pageId: '769526139583285',
      name: null,
      pictureUrl: null,
    })
  })

  it('keeps expired-token errors', async () => {
    const fetchImpl = (async () => json({ error: { message: 'expired', code: 190 } }, 400)) as typeof fetch
    await expect(fetchPageProfile('EAAtoken', fetchImpl)).rejects.toThrow('expired')
  })
})

describe('explainFbPageError', () => {
  it('reads code 10 as a missing read permission, not the 24-hour window', async () => {
    const { explainFbPageError, explainMessengerError } = await import('./api')
    const { MetaApiError } = await import('./api')
    const err = new MetaApiError('(#10) Permission denied', 400, 10)
    expect(explainFbPageError(err, 'read')).toContain('pages_read_user_content')
    expect(explainFbPageError(err, 'manage')).toContain('pages_manage_engagement')
    expect(explainMessengerError(err)).toContain('24 hours')
  })
  it('keeps expired tokens and other errors readable', async () => {
    const { explainFbPageError } = await import('./api')
    const { MetaApiError } = await import('./api')
    expect(explainFbPageError(new MetaApiError('expired', 400, 190), 'read')).toContain('Reconnect')
    expect(explainFbPageError(new MetaApiError('Something odd', 500, 1), 'read')).toBe('Something odd')
    expect(explainFbPageError(new Error('x'), 'read')).toContain('could not be reached')
  })
})

describe('subscribePage', () => {
  it('asks for messages, comments and lead forms together, dropping what the Page access lacks', async () => {
    const tried: string[] = []
    const fetchImpl = (async (url: string) => {
      const fields = new URL(String(url)).searchParams.get('subscribed_fields') ?? ''
      tried.push(fields)
      if (fields.includes('feed')) return json({ error: { message: 'requires pages_read_engagement', code: 200 } }, 400)
      return json({ success: true })
    }) as typeof fetch
    await expect(subscribePage('EAAtoken', '769526139583285', fetchImpl)).resolves.toEqual({ feed: false, leadgen: true, leadgenError: null })
    expect(tried[0]).toBe('messages,messaging_postbacks,message_echoes,feed,leadgen')
    expect(tried[1]).toBe('messages,messaging_postbacks,message_echoes,leadgen')
  })

  it('keeps messages on and explains why lead forms failed', async () => {
    const fetchImpl = (async (url: string) => {
      const fields = new URL(String(url)).searchParams.get('subscribed_fields') ?? ''
      if (fields.includes('leadgen')) return json({ error: { message: 'requires leads_retrieval', code: 200 } }, 400)
      return json({ success: true })
    }) as typeof fetch
    await expect(subscribePage('EAAtoken', '769526139583285', fetchImpl)).resolves.toEqual({
      feed: true,
      leadgen: false,
      leadgenError: 'requires leads_retrieval',
    })
  })
})

describe('resolvePageAccess', () => {
  it('keeps a Page access as it is', async () => {
    const fetchImpl = (async () => json({ error: { message: '(#100) Tried accessing nonexisting field (accounts)', code: 100 } }, 400)) as typeof fetch
    await expect(resolvePageAccess('EAApage', null, fetchImpl)).resolves.toEqual({ token: 'EAApage', fromUser: false })
  })

  it("uses the Page's own access from a system user's access", async () => {
    const fetchImpl = (async () =>
      json({ data: [{ id: '769526139583285', name: 'Growwlisting', access_token: 'EAApageFromSystemUser' }] })) as typeof fetch
    await expect(resolvePageAccess('EAAsystem', null, fetchImpl)).resolves.toEqual({ token: 'EAApageFromSystemUser', fromUser: true })
  })

  it('picks the workspace Page when several come back, and explains otherwise', async () => {
    const fetchImpl = (async () =>
      json({
        data: [
          { id: '111111', name: 'Shop A', access_token: 'EAAa' },
          { id: '222222', name: 'Shop B', access_token: 'EAAb' },
        ],
      })) as typeof fetch
    await expect(resolvePageAccess('EAAuser', '222222', fetchImpl)).resolves.toEqual({ token: 'EAAb', fromUser: true })
    await expect(resolvePageAccess('EAAuser', null, fetchImpl)).rejects.toThrow(/several Pages \(Shop A, Shop B\)/)
  })

  it('stops on an expired access', async () => {
    const fetchImpl = (async () => json({ error: { message: 'Session has expired', code: 190 } }, 400)) as typeof fetch
    await expect(resolvePageAccess('EAAold', null, fetchImpl)).rejects.toThrow(/expired/)
  })
})
