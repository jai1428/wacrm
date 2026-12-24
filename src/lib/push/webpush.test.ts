import { createPublicKey, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { b64url, encryptPayload, generateVapidKeys, isPushEndpoint, vapidAuthorization } from './webpush'

describe('web push', () => {
  it('matches the RFC 8291 example exactly', () => {
    const out = encryptPayload(
      Buffer.from('When I grow up, I want to be a watermelon'),
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      'BTBZMqHH6r4Tts7J_aSIgg',
      { salt: b64url.decode('DGv6ra1nlYgDCS1FRnbzlw'), senderPrivate: b64url.decode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') },
    )
    expect(b64url.encode(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    )
  })

  it('signs a VAPID header the public key verifies', () => {
    const keys = generateVapidKeys()
    expect(b64url.decode(keys.publicKey).length).toBe(65)
    const h = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 'mailto:support@metawox.com', 1_800_000_000_000)
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!
    expect(m[4]).toBe(keys.publicKey)
    const claims = JSON.parse(b64url.decode(m[2]).toString())
    expect(claims).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 43200, sub: 'mailto:support@metawox.com' })
    const raw = b64url.decode(keys.publicKey)
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64url.encode(raw.subarray(1, 33)), y: b64url.encode(raw.subarray(33)) }, format: 'jwk' })
    expect(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, b64url.decode(m[3]))).toBe(true)
  })

  it('only delivers to browser push services', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true)
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true)
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true)
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true)
    expect(isPushEndpoint('https://evil.example.com/push')).toBe(false)
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false)
  })
})
