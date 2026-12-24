/**
 * Web Push (roadmap #40) with Node's own crypto: VAPID signing (RFC 8292)
 * and aes128gcm payload encryption (RFC 8291). No third-party package.
 */
import { createECDH, createCipheriv, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'

export const b64url = {
  encode: (buf: Buffer | Uint8Array) => Buffer.from(buf).toString('base64url'),
  decode: (s: string) => Buffer.from(s.replace(/=+$/, ''), 'base64url'),
}

export interface VapidKeys {
  /** Uncompressed P-256 public key, base64url (65 bytes). Given to browsers. */
  publicKey: string
  /** Private key as a JWK JSON string. Server only. */
  privateJwk: string
}

/** A new VAPID key pair. */
export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const raw = Buffer.concat([Buffer.from([4]), b64url.decode(jwk.x), b64url.decode(jwk.y)])
  return { publicKey: b64url.encode(raw), privateJwk: JSON.stringify(privateKey.export({ format: 'jwk' })) }
}

function privateKeyOf(jwk: string): KeyObject {
  return createPrivateKey({ key: JSON.parse(jwk), format: 'jwk' })
}

/** The VAPID Authorization header for one push service. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): string {
  const aud = new URL(endpoint).origin
  const header = b64url.encode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64url.encode(Buffer.from(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })))
  const unsigned = `${header}.${claims}`
  const sig = sign('sha256', Buffer.from(unsigned), { key: privateKeyOf(keys.privateJwk), dsaEncoding: 'ieee-p1363' })
  return `vapid t=${unsigned}.${b64url.encode(sig)}, k=${keys.publicKey}`
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac('sha256', key).update(data).digest()
}

/**
 * Encrypts a payload for one browser subscription (aes128gcm, a single
 * record). `p256dh` and `auth` come from the browser's PushSubscription.
 * `salt` and `senderKeys` are only passed in tests.
 */
export function encryptPayload(
  payload: Buffer,
  p256dh: string,
  auth: string,
  opts: { salt?: Buffer; senderPrivate?: Buffer } = {},
): Buffer {
  const uaPublic = b64url.decode(p256dh)
  const authSecret = b64url.decode(auth)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('Bad subscription key')
  if (authSecret.length < 16) throw new Error('Bad subscription secret')

  const ecdh = createECDH('prime256v1')
  if (opts.senderPrivate) ecdh.setPrivateKey(opts.senderPrivate)
  else ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const shared = ecdh.computeSecret(uaPublic)

  const prkKey = hmac(authSecret, shared)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])])
  const ikm = hmac(prkKey, keyInfo)
  const salt = opts.salt ?? randomBytes(16)
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)

  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])

  const rs = Buffer.alloc(4)
  rs.writeUInt32BE(4096)
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body])
}

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Push services we deliver to (the browsers' own). */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    if (u.protocol !== 'https:') return false
    const h = u.hostname
    return (
      h === 'fcm.googleapis.com' ||
      h === 'android.googleapis.com' ||
      h.endsWith('.push.services.mozilla.com') ||
      h === 'updates.push.services.mozilla.com' ||
      h.endsWith('.notify.windows.com') ||
      h === 'web.push.apple.com' ||
      h.endsWith('.push.apple.com')
    )
  } catch {
    return false
  }
}

/** Sends one push. "gone" means the browser dropped the subscription: delete it. */
export async function sendPush(target: PushTarget, message: object, keys: VapidKeys, subject: string): Promise<PushOutcome> {
  if (!isPushEndpoint(target.endpoint)) return 'gone'
  const body = encryptPayload(Buffer.from(JSON.stringify(message)), target.p256dh, target.auth)
  try {
    const res = await fetch(target.endpoint, {
      method: 'POST',
      headers: {
        Authorization: vapidAuthorization(target.endpoint, keys, subject),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'high',
      },
      body: new Uint8Array(body),
      cache: 'no-store',
    })
    if (res.status === 404 || res.status === 410) return 'gone'
    return res.ok ? 'sent' : 'failed'
  } catch {
    return 'failed'
  }
}
