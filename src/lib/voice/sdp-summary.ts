// Voice AI agent (roadmap #34A): a short, IP-free summary of an SDP, kept
// on the call row to diagnose why audio did or didn't flow between
// WhatsApp and the voice provider.

export interface SdpSummary {
  iceLite: boolean
  candidates: string[]
  setup: string | null
  fingerprint: boolean
  audioCodecs: string[]
  direction: string | null
  dataChannel: boolean
  bundle: boolean
  rtcpMux: boolean
}

export function summarizeSdp(sdp: string | null | undefined): SdpSummary | null {
  if (!sdp) return null
  const lines = sdp.split(/\r?\n/)
  const candidates = lines
    .filter((l) => l.startsWith('a=candidate:'))
    .map((l) => {
      const p = l.split(' ')
      // a=candidate:<foundation> <component> <transport> <priority> <ip> <port> typ <type>
      const transport = (p[2] ?? '').toLowerCase()
      const type = p[p.indexOf('typ') + 1] ?? '?'
      return `${transport}/${type}`
    })
  const codecs = lines
    .filter((l) => l.startsWith('a=rtpmap:'))
    .map((l) => l.split(' ')[1]?.split('/')[0]?.toLowerCase() ?? '')
    .filter(Boolean)
  return {
    iceLite: lines.some((l) => l.trim() === 'a=ice-lite'),
    candidates: [...new Set(candidates)].slice(0, 10),
    setup: lines.find((l) => l.startsWith('a=setup:'))?.slice(8).trim() ?? null,
    fingerprint: lines.some((l) => l.startsWith('a=fingerprint:')),
    audioCodecs: [...new Set(codecs)].slice(0, 8),
    direction: lines.find((l) => /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(l.trim()))?.slice(2).trim() ?? null,
    dataChannel: lines.some((l) => l.startsWith('m=application')),
    bundle: lines.some((l) => l.startsWith('a=group:BUNDLE')),
    rtcpMux: lines.some((l) => l.trim() === 'a=rtcp-mux'),
  }
}
