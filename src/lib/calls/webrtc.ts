// WhatsApp Calling (roadmap #33): the browser side of a call. The agent's
// browser is the business end of the WebRTC session; Meta sends and
// takes complete session descriptions (no trickle ICE), so we wait for
// candidate gathering before handing ours over.

const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]

export function callsSupported(): boolean {
  return typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export async function getMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
}

function waitForIce(pc: RTCPeerConnection, timeoutMs = 3000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check)
      clearTimeout(timer)
      resolve()
    }
    const check = () => {
      if (pc.iceGatheringState === 'complete') done()
    }
    const timer = setTimeout(done, timeoutMs)
    pc.addEventListener('icegatheringstatechange', check)
  })
}

export interface CallSession {
  pc: RTCPeerConnection
  mic: MediaStream
  audio: HTMLAudioElement
  close: () => void
  setMuted: (muted: boolean) => void
}

function session(mic: MediaStream): CallSession {
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
  for (const track of mic.getTracks()) pc.addTrack(track, mic)
  const audio = new Audio()
  audio.autoplay = true
  pc.addEventListener('track', (e) => {
    audio.srcObject = e.streams[0] ?? new MediaStream([e.track])
    void audio.play().catch(() => {})
  })
  return {
    pc,
    mic,
    audio,
    close: () => {
      for (const t of mic.getTracks()) t.stop()
      try {
        pc.close()
      } catch {
        // already closed
      }
      audio.srcObject = null
    },
    setMuted: (muted) => {
      for (const t of mic.getAudioTracks()) t.enabled = !muted
    },
  }
}

/** Answer an incoming call: apply Meta's offer, return our answer. */
export async function answerCall(offerSdp: string, mic: MediaStream): Promise<{ call: CallSession; sdp: string }> {
  const call = session(mic)
  await call.pc.setRemoteDescription({ type: 'offer', sdp: offerSdp })
  const answer = await call.pc.createAnswer()
  await call.pc.setLocalDescription(answer)
  await waitForIce(call.pc)
  return { call, sdp: call.pc.localDescription?.sdp ?? answer.sdp ?? '' }
}

/** Start an outgoing call: our offer goes to Meta; their answer arrives later. */
export async function offerCall(mic: MediaStream): Promise<{ call: CallSession; sdp: string }> {
  const call = session(mic)
  const offer = await call.pc.createOffer({ offerToReceiveAudio: true })
  await call.pc.setLocalDescription(offer)
  await waitForIce(call.pc)
  return { call, sdp: call.pc.localDescription?.sdp ?? offer.sdp ?? '' }
}

export async function applyAnswer(call: CallSession, answerSdp: string): Promise<void> {
  if (call.pc.remoteDescription) return
  await call.pc.setRemoteDescription({ type: 'answer', sdp: answerSdp })
}

/** A soft two-tone ring while a call is waiting. Returns a stop function. */
export function startRinging(): () => void {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return () => {}
  const ctx = new AudioContext()
  let stopped = false
  const ring = () => {
    if (stopped) return
    const now = ctx.currentTime
    for (const freq of [440, 480]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.05)
      gain.gain.setValueAtTime(0.06, now + 1.2)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 1.35)
    }
  }
  ring()
  const timer = setInterval(ring, 3000)
  return () => {
    stopped = true
    clearInterval(timer)
    void ctx.close().catch(() => {})
  }
}
