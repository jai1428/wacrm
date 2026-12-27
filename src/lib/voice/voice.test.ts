import { describe, expect, it, vi } from 'vitest'
import { buildInstructions } from './agent'
import { RealtimeError, callIdFromLocation, explainRealtimeError, sessionConfig, startRealtimeCall } from './openai-realtime'

describe('openai realtime', () => {
  it('reads the call id from Location', () => {
    expect(callIdFromLocation('/v1/realtime/calls/rtc_u1_9c65')).toBe('rtc_u1_9c65')
    expect(callIdFromLocation(null)).toBeNull()
  })
  it('posts the offer and session and returns the answer', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n', { status: 201, headers: { Location: '/v1/realtime/calls/rtc_1' } }))
    const r = await startRealtimeCall({ apiKey: 'sk-test', offerSdp: 'v=0 offer', session: { model: 'gpt-realtime-2.1', voice: 'marin', instructions: 'hi' } }, fetchImpl)
    expect(r).toEqual({ answerSdp: 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n', callId: 'rtc_1' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/realtime/calls')
    const form = init.body as FormData
    expect(form.get('sdp')).toBe('v=0 offer')
    expect(JSON.parse(String(form.get('session')))).toMatchObject({ type: 'realtime', model: 'gpt-realtime-2.1', audio: { output: { voice: 'marin' } } })
  })
  it('explains errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 }))
    await expect(startRealtimeCall({ apiKey: 'sk-x', offerSdp: 'v=0', session: { model: 'm', voice: 'v', instructions: '' } }, fetchImpl)).rejects.toBeInstanceOf(RealtimeError)
    expect(explainRealtimeError(new RealtimeError('x', 401))).toContain('refused the key')
    expect(sessionConfig({ model: 'm', voice: 'v', instructions: 'i' })).toHaveProperty('instructions', 'i')
  })
})

describe('buildInstructions', () => {
  it('includes greeting, business, chat prompt and safety lines', () => {
    const text = buildInstructions({ businessName: 'Growwlisting', chatPrompt: 'We list factories.', voiceInstructions: 'Ask the city.', greeting: null, customerName: 'Jai' })
    expect(text).toContain('Growwlisting')
    expect(text).toContain('named Jai')
    expect(text).toContain('Thank you for calling Growwlisting')
    expect(text).toContain('Ask the city.')
    expect(text).toContain('We list factories.')
    expect(text).toContain('OTPs')
  })
})
