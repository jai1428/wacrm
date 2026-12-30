import { BRAND } from '@/lib/brand'
/**
 * Browser side of the Metawox app (roadmap #40): service worker,
 * install prompt and push subscription. Safe to import anywhere; every
 * function checks for browser support first.
 */

export type PushSupport = 'supported' | 'needs-install' | 'unsupported'

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** iPhones only allow push from an app added to the Home Screen. */
export function pushSupport(): PushSupport {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported'
  if (!('PushManager' in window) || !('Notification' in window)) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported'
  return 'supported'
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    return null
  }
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function deviceLabel(): string {
  const ua = navigator.userAgent
  const os = /android/i.test(ua) ? 'Android' : isIos() ? 'iPhone or iPad' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : /linux/i.test(ua) ? 'Linux' : 'Device'
  const browser = /edg\//i.test(ua) ? 'Edge' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox|fxios/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'Browser'
  return `${os} · ${isStandalone() ? 'App' : browser}`
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker?.getRegistration('/')
  return (await reg?.pushManager.getSubscription()) ?? null
}

/** Asks for permission, subscribes this device and saves it. Returns an error message or null. */
export async function enablePush(): Promise<string | null> {
  if (pushSupport() !== 'supported') return 'This browser cannot show notifications.'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'Notifications are blocked. Allow them for this site in your browser settings, then try again.'
  const reg = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready)
  const res = await fetch('/api/push/key')
  const json = (await res.json().catch(() => ({}))) as { publicKey?: string; error?: string }
  if (!res.ok || !json.publicKey) return json.error ?? `Could not reach ${BRAND.name}. Try again.`
  let sub = await reg.pushManager.getSubscription()
  if (sub) {
    // A subscription made with another key can't receive our pushes.
    const current = sub.options.applicationServerKey
    const same = current && btoa(String.fromCharCode(...new Uint8Array(current))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === json.publicKey
    if (!same) {
      await sub.unsubscribe()
      sub = null
    }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(json.publicKey) })
  const data = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  const save = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: data.endpoint, keys: data.keys, label: deviceLabel() }),
  })
  if (!save.ok) {
    const e = (await save.json().catch(() => ({}))) as { error?: string }
    return e.error ?? 'Could not save this device.'
  }
  return null
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  await fetch('/api/push/subscribe', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) })
  await sub.unsubscribe()
}

/** The browser's "install app" event, kept until the person asks to install. */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

export function captureInstallPrompt(): void {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    listeners.forEach((l) => l())
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    listeners.forEach((l) => l())
  })
}

export function canPromptInstall(): boolean {
  return !!deferred
}

export function onInstallChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  await deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  listeners.forEach((l) => l())
  return outcome === 'accepted'
}
