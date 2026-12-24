import { isBusinessScopedUserId } from '@/lib/whatsapp/wa-identity'
import { metaApiBase } from '@/lib/whatsapp/meta-version'

import { FLOW_SCREEN } from './form-def'

interface GraphResult {
  ok: boolean
  status: number
  body: Record<string, unknown> | null
}

async function graph(path: string, token: string, payload?: unknown): Promise<GraphResult> {
  const res = await fetch(`${metaApiBase()}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    cache: 'no-store',
  })
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
  return { ok: res.ok, status: res.status, body }
}

function errorText(body: Record<string, unknown> | null, status: number): string {
  const err = (body?.error ?? null) as { message?: string; error_user_msg?: string; error_user_title?: string } | null
  return (err?.error_user_msg || err?.message || `Meta returned ${status}`).slice(0, 1000)
}

/** Meta's validation problems as readable lines. */
export function validationText(body: Record<string, unknown> | null): string | null {
  const list = body?.validation_errors
  if (!Array.isArray(list) || list.length === 0) return null
  return list
    .map((e) => {
      const v = e as { error?: string; message?: string; error_type?: string }
      return v.message || v.error || v.error_type || 'Invalid form'
    })
    .join(' ')
    .slice(0, 1000)
}

/**
 * Creates and publishes a Flow on the WhatsApp Business Account in one
 * call. A published Flow can't be changed, so each publish makes a new one.
 */
export async function publishFlow(
  wabaId: string,
  token: string,
  args: { name: string; category: string; flowJson: unknown },
): Promise<{ flowId: string } | { error: string }> {
  const res = await graph(`${encodeURIComponent(wabaId)}/flows`, token, {
    name: args.name.slice(0, 200),
    categories: [args.category],
    flow_json: JSON.stringify(args.flowJson),
    publish: true,
  })
  if (!res.ok) return { error: errorText(res.body, res.status) }
  const problems = validationText(res.body)
  const id = typeof res.body?.id === 'string' ? res.body.id : null
  if (problems) return { error: `WhatsApp rejected the form: ${problems}` }
  if (!id) return { error: 'Meta did not return a form id.' }
  return { flowId: id }
}

/** Retires an older published Flow. Best effort. */
export async function deprecateFlow(flowId: string, token: string): Promise<void> {
  try {
    await graph(`${encodeURIComponent(flowId)}/deprecate`, token)
  } catch {
    // An old flow left published does no harm.
  }
}

/** Sends the form as an interactive Flow message. Throws with Meta's message on failure. */
export async function sendFlowMessage(args: {
  phoneNumberId: string
  token: string
  to: string
  flowId: string
  flowToken: string
  buttonLabel: string
  body: string
}): Promise<string> {
  const recipient = isBusinessScopedUserId(args.to)
    ? { recipient: args.to.trim() }
    : { recipient_type: 'individual', to: args.to }
  const res = await graph(`${encodeURIComponent(args.phoneNumberId)}/messages`, args.token, {
    messaging_product: 'whatsapp',
    ...recipient,
    type: 'interactive',
    interactive: {
      type: 'flow',
      body: { text: args.body },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_token: args.flowToken,
          flow_id: args.flowId,
          flow_cta: args.buttonLabel,
          flow_action: 'navigate',
          flow_action_payload: { screen: FLOW_SCREEN },
        },
      },
    },
  })
  if (!res.ok) throw new Error(errorText(res.body, res.status))
  const messages = res.body?.messages
  const id = Array.isArray(messages) ? (messages[0] as { id?: string } | undefined)?.id : undefined
  if (!id) throw new Error('Meta did not return a message id.')
  return id
}
