// WhatsApp Calling (roadmap #33): calls to the Cloud API Calling
// endpoints, with the workspace's WhatsApp connection.

import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { metaApiVersion } from '@/lib/whatsapp/meta-version'

/** The Calling API needs Graph v23.0 or newer. */
export function callingApiBase(version: string = metaApiVersion()): string {
  const major = Number(version.replace(/^v/, '').split('.')[0])
  return `https://graph.facebook.com/${Number.isFinite(major) && major >= 23 ? version : 'v23.0'}`
}

export class CallApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null
  ) {
    super(message)
    this.name = 'CallApiError'
  }
}

export interface WaConnection {
  phoneNumberId: string
  wabaId: string | null
  token: string
}

export async function loadWaConnection(db: SupabaseClient, accountId: string): Promise<WaConnection | null> {
  const { data } = await db
    .from('whatsapp_config')
    .select('phone_number_id, waba_id, access_token')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data?.phone_number_id || !data.access_token) return null
  try {
    return {
      phoneNumberId: String(data.phone_number_id),
      wabaId: (data.waba_id as string | null) ?? null,
      token: decrypt(String(data.access_token)),
    }
  } catch {
    return null
  }
}

type FetchLike = typeof fetch

async function graph<T>(conn: WaConnection, path: string, init: RequestInit, fetchImpl: FetchLike = fetch): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(`${callingApiBase()}/${conn.phoneNumberId}/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    throw new CallApiError(err instanceof Error ? err.message : 'Network error')
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_user_msg?: string } }
  if (!res.ok || body.error) {
    throw new CallApiError(body.error?.error_user_msg ?? body.error?.message ?? `WhatsApp error ${res.status}`, body.error?.code ?? null)
  }
  return body
}

export type CallAction = 'pre_accept' | 'accept' | 'reject' | 'terminate'

/** Answer, reject or end a call. accept/pre_accept carry our SDP answer. */
export async function callAction(conn: WaConnection, callId: string, action: CallAction, sdp?: string, fetchImpl?: FetchLike): Promise<void> {
  await graph<{ success?: boolean }>(
    conn,
    'calls',
    {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        call_id: callId,
        action,
        ...(sdp ? { session: { sdp_type: 'answer', sdp } } : {}),
      }),
    },
    fetchImpl
  )
}

/** Start a call to a customer with our SDP offer. Returns Meta's call id. */
export async function startCall(conn: WaConnection, to: string, sdp: string, fetchImpl?: FetchLike): Promise<string> {
  const body = await graph<{ calls?: { id?: string }[] }>(
    conn,
    'calls',
    {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', to, action: 'connect', session: { sdp_type: 'offer', sdp } }),
    },
    fetchImpl
  )
  const id = body.calls?.[0]?.id
  if (!id) throw new CallApiError('WhatsApp did not return a call id')
  return id
}

export interface CallPermission {
  status: 'no_permission' | 'temporary' | 'permanent'
  expiresAt: string | null
  canCall: boolean
  canAsk: boolean
}

/** Whether we may call this customer now, or ask them for permission. */
export async function getCallPermission(conn: WaConnection, waId: string, fetchImpl?: FetchLike): Promise<CallPermission> {
  const body = await graph<{
    permission?: { status?: string; expiration_time?: number }
    actions?: { action_name?: string; can_perform_action?: boolean }[]
  }>(conn, `call_permissions?user_wa_id=${encodeURIComponent(waId)}`, { method: 'GET' }, fetchImpl)
  const status = body.permission?.status === 'temporary' || body.permission?.status === 'permanent' ? body.permission.status : 'no_permission'
  const can = (name: string) => body.actions?.find((a) => a.action_name === name)?.can_perform_action === true
  return {
    status,
    expiresAt: body.permission?.expiration_time ? new Date(body.permission.expiration_time * 1000).toISOString() : null,
    canCall: can('start_call'),
    canAsk: can('send_call_permission_request'),
  }
}

/** Ask the customer to allow calls (inside the 24-hour window). Returns the message id. */
export async function sendCallPermissionRequest(conn: WaConnection, to: string, text: string, fetchImpl?: FetchLike): Promise<string> {
  const body = await graph<{ messages?: { id?: string }[] }>(
    conn,
    'messages',
    {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive: { type: 'call_permission_request', action: { name: 'call_permission_request' }, body: { text } },
      }),
    },
    fetchImpl
  )
  return body.messages?.[0]?.id ?? ''
}

export interface CallingSettings {
  enabled: boolean
  showCallButton: boolean
  askAfterCalls: boolean
  hours: { enabled: boolean; timezone: string; days: { day: string; open: string; close: string }[] }
}

export const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const

type RawCalling = {
  status?: string
  call_icon_visibility?: string
  callback_permission_status?: string
  call_hours?: {
    status?: string
    timezone_id?: string
    weekly_operating_hours?: { day_of_week?: string; open_time?: string; close_time?: string }[]
  }
}

const hhmm = (v: string | undefined) => (v ?? '').replace(':', '').padStart(4, '0').slice(0, 4)

export function fromRawCalling(raw: RawCalling | undefined): CallingSettings {
  return {
    enabled: raw?.status === 'ENABLED',
    showCallButton: raw?.call_icon_visibility !== 'DISABLE_ALL',
    askAfterCalls: raw?.callback_permission_status === 'ENABLED',
    hours: {
      enabled: raw?.call_hours?.status === 'ENABLED',
      timezone: raw?.call_hours?.timezone_id || 'Asia/Kolkata',
      days: (raw?.call_hours?.weekly_operating_hours ?? [])
        .filter((d) => d.day_of_week && d.open_time && d.close_time)
        .map((d) => ({ day: String(d.day_of_week), open: hhmm(d.open_time), close: hhmm(d.close_time) })),
    },
  }
}

export function toRawCalling(s: CallingSettings): RawCalling & { call_hours?: unknown } {
  const days = s.hours.days.filter((d) => (WEEK as readonly string[]).includes(d.day) && /^\d{4}$/.test(d.open) && /^\d{4}$/.test(d.close) && d.open < d.close)
  return {
    status: s.enabled ? 'ENABLED' : 'DISABLED',
    call_icon_visibility: s.showCallButton ? 'DEFAULT' : 'DISABLE_ALL',
    callback_permission_status: s.askAfterCalls ? 'ENABLED' : 'DISABLED',
    ...(s.hours.enabled && days.length
      ? {
          call_hours: {
            status: 'ENABLED',
            timezone_id: s.hours.timezone || 'Asia/Kolkata',
            weekly_operating_hours: days.map((d) => ({ day_of_week: d.day, open_time: d.open, close_time: d.close })),
          },
        }
      : {}),
  }
}

export async function getCallingSettings(conn: WaConnection, fetchImpl?: FetchLike): Promise<CallingSettings> {
  const body = await graph<{ calling?: RawCalling }>(conn, 'settings', { method: 'GET' }, fetchImpl)
  return fromRawCalling(body.calling)
}

export function disabledHours(s: CallingSettings) {
  const saved = s.hours.days.filter((d) => (WEEK as readonly string[]).includes(d.day) && /^\d{4}$/.test(d.open) && /^\d{4}$/.test(d.close) && d.open < d.close)
  const days = saved.length ? saved : WEEK.map((day) => ({ day, open: '0000', close: '2359' }))
  return {
    status: 'DISABLED',
    timezone_id: s.hours.timezone || 'Asia/Kolkata',
    weekly_operating_hours: days.map((d) => ({ day_of_week: d.day, open_time: d.open, close_time: d.close })),
  }
}

export async function saveCallingSettings(conn: WaConnection, s: CallingSettings, fetchImpl?: FetchLike): Promise<void> {
  const calling = toRawCalling(s)
  // Turning call hours off is done by sending them with status DISABLED.
  // Meta still wants a non-empty week, so send the saved days (or all day,
  // every day) along with it.
  const payload = s.hours.enabled ? calling : { ...calling, call_hours: disabledHours(s) }
  await graph<{ success?: boolean }>(conn, 'settings', { method: 'POST', body: JSON.stringify({ calling: payload }) }, fetchImpl)
}

/** Plain-words explanation for the common Calling API errors. */
export function explainCallError(err: unknown): string {
  if (!(err instanceof CallApiError)) return 'WhatsApp could not be reached. Please try again.'
  if (err.code === 138006) return 'This customer hasn\u2019t allowed calls from your business yet. Ask them first.'
  if (/calling.*(not enabled|disabled)/i.test(err.message)) return 'Calling isn\u2019t turned on for your WhatsApp number. Turn it on in Settings \u2192 WhatsApp \u2192 Calling.'
  if (err.code === 190) return 'Your WhatsApp connection has expired. Reconnect it in Settings \u2192 WhatsApp.'
  return err.message
}
