// Voice AI agent (roadmap #34A): OpenAI Realtime calls over WebRTC.
//
// We hand OpenAI the SDP offer WhatsApp sent for the call and get back an
// SDP answer, which goes to WhatsApp. Audio then flows between WhatsApp's
// and OpenAI's media servers; Metawox carries no audio. Server only.
//
// Docs: https://developers.openai.com/api/docs/guides/realtime-webrtc
//       POST /v1/realtime/calls (multipart: sdp + session) → SDP answer,
//       Location: /v1/realtime/calls/{call_id}
//       POST /v1/realtime/calls/{call_id}/hangup

type FetchLike = typeof fetch

const BASE = 'https://api.openai.com/v1/realtime/calls'

export class RealtimeError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'RealtimeError'
  }
}

export interface RealtimeSession {
  model: string
  voice: string
  instructions: string
}

export function sessionConfig(s: RealtimeSession): Record<string, unknown> {
  return {
    type: 'realtime',
    model: s.model,
    instructions: s.instructions,
    audio: {
      input: { turn_detection: { type: 'semantic_vad' } },
      output: { voice: s.voice },
    },
  }
}

/** The call id from a Location header such as /v1/realtime/calls/rtc_123. */
export function callIdFromLocation(location: string | null): string | null {
  if (!location) return null
  const m = /\/realtime\/calls\/([A-Za-z0-9_-]+)/.exec(location)
  return m ? m[1] : null
}

export async function startRealtimeCall(
  args: { apiKey: string; offerSdp: string; session: RealtimeSession },
  fetchImpl: FetchLike = fetch
): Promise<{ answerSdp: string; callId: string | null }> {
  const form = new FormData()
  form.set('sdp', args.offerSdp)
  form.set('session', JSON.stringify(sessionConfig(args.session)))
  let res: Response
  try {
    res = await fetchImpl(BASE, { method: 'POST', headers: { Authorization: `Bearer ${args.apiKey}` }, body: form })
  } catch {
    throw new RealtimeError('OpenAI could not be reached', 502)
  }
  const text = await res.text()
  if (!res.ok) {
    let message = `OpenAI answered ${res.status}`
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message
    } catch {
      // not JSON
    }
    throw new RealtimeError(message, res.status)
  }
  if (!text.trim().startsWith('v=')) throw new RealtimeError('OpenAI did not return an SDP answer', 502)
  return { answerSdp: text, callId: callIdFromLocation(res.headers.get('location')) }
}

export async function hangupRealtimeCall(apiKey: string, callId: string, fetchImpl: FetchLike = fetch): Promise<void> {
  if (!/^[A-Za-z0-9_-]+$/.test(callId)) return
  try {
    await fetchImpl(`${BASE}/${callId}/hangup`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` } })
  } catch {
    // The session also ends on its own when the audio stops.
  }
}

/** Plain words for the errors an admin can fix. */
export function explainRealtimeError(err: unknown): string {
  if (!(err instanceof RealtimeError)) return 'The voice AI could not be reached.'
  if (err.status === 401) return 'OpenAI refused the key. Check the OpenAI key in AI agents \u2192 Voice agent.'
  if (err.status === 429) return 'Your OpenAI account is out of credit or over its rate limit.'
  if (err.status === 404) return `OpenAI doesn\u2019t offer this voice model to your account (${err.message}).`
  return err.message
}
