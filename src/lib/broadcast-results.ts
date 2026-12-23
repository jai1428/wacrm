import type { BroadcastRecipient } from '@/types';
import type { CsvAudienceRow } from '@/lib/broadcast-audience';

/** Why a message failed, grouped from Meta's error code. */
export type FailureReason =
  | 'not_on_whatsapp'
  | 'frequency_limit'
  | 'opted_out'
  | 'rate_limit'
  | 'template'
  | 'payment'
  | 'invalid_number'
  | 'wallet_empty'
  | 'other';

export const FAILURE_REASONS: Record<
  FailureReason,
  { label: string; hint: string; retarget: boolean }
> = {
  not_on_whatsapp: {
    label: 'Not on WhatsApp',
    hint: "The number isn't on WhatsApp, or the person hasn't accepted WhatsApp's latest terms.",
    retarget: false,
  },
  frequency_limit: {
    label: 'Meta frequency limit',
    hint: 'Meta held it back because this person got many marketing messages recently. Try again in a few days.',
    retarget: true,
  },
  opted_out: {
    label: 'Stopped marketing messages',
    hint: 'The person has turned off marketing messages from businesses.',
    retarget: false,
  },
  rate_limit: {
    label: 'Sending limit reached',
    hint: "Your number hit Meta's daily or speed limit. Send again once the limit resets.",
    retarget: true,
  },
  template: {
    label: 'Template problem',
    hint: 'The template was paused, rejected, changed, or its variables did not match. Check it on the Templates page.',
    retarget: true,
  },
  payment: {
    label: 'Meta payment issue',
    hint: 'Meta could not charge your WhatsApp Business account. Add or fix the payment method in Meta Business Settings.',
    retarget: true,
  },
  invalid_number: {
    label: 'Invalid number',
    hint: 'The contact has no valid phone number. Fix it on the contact.',
    retarget: false,
  },
  wallet_empty: {
    label: 'Message wallet empty',
    hint: 'Sending paused because the message wallet ran out. Recharge in Settings, then send again.',
    retarget: true,
  },
  other: {
    label: 'Other errors',
    hint: 'See the error column in the table below for details.',
    retarget: true,
  },
};

/** The Meta error code in a stored error message such as "[131026] Message undeliverable". */
export function failureCode(message: string | null | undefined): number | null {
  if (!message) return null;
  const bracket = /\[(\d{3,6})\]/.exec(message);
  if (bracket) return Number(bracket[1]);
  const hash = /#(\d{3,6})\b/.exec(message) ?? /\b(13\d{4}|80007|470|368)\b/.exec(message);
  return hash ? Number(hash[1]) : null;
}

export function classifyFailure(message: string | null | undefined): FailureReason {
  const text = (message ?? '').toLowerCase();
  if (text.includes('no valid phone')) return 'invalid_number';
  if (text.includes('message wallet is empty')) return 'wallet_empty';
  const code = failureCode(message);
  if (code === null) return 'other';
  if (code === 131026 || code === 133010 || code === 131021) return 'not_on_whatsapp';
  if (code === 131049) return 'frequency_limit';
  if (code === 131050) return 'opted_out';
  if (code === 131048 || code === 131056 || code === 130429 || code === 80007) return 'rate_limit';
  if (code === 131042) return 'payment';
  if (code >= 132000 && code < 133000) return 'template';
  return 'other';
}

/** Groups of recipients a broadcast can be retargeted to. */
export type ResultSegment = 'read_no_reply' | 'delivered_not_read' | 'replied' | 'pending';

export const SEGMENTS: Record<ResultSegment, { label: string; hint: string }> = {
  replied: { label: 'Replied', hint: 'Replied within 7 days of the broadcast.' },
  read_no_reply: { label: 'Read, no reply', hint: 'Opened the message but did not reply.' },
  delivered_not_read: {
    label: 'Delivered, not read',
    hint: "Got the message but hasn't opened it. People who turned off read receipts show here too.",
  },
  pending: { label: 'Not sent yet', hint: 'Still waiting to be sent.' },
};

export interface BroadcastResults {
  total: number;
  engaged: number;
  segments: Record<ResultSegment, BroadcastRecipient[]>;
  failures: { reason: FailureReason; recipients: BroadcastRecipient[] }[];
  failedTotal: number;
}

export function summariseResults(recipients: readonly BroadcastRecipient[]): BroadcastResults {
  const segments: Record<ResultSegment, BroadcastRecipient[]> = {
    replied: [],
    read_no_reply: [],
    delivered_not_read: [],
    pending: [],
  };
  const byReason = new Map<FailureReason, BroadcastRecipient[]>();
  let failedTotal = 0;

  for (const r of recipients) {
    if (r.status === 'replied') segments.replied.push(r);
    else if (r.status === 'read') segments.read_no_reply.push(r);
    else if (r.status === 'delivered') segments.delivered_not_read.push(r);
    else if (r.status === 'pending') segments.pending.push(r);
    else if (r.status === 'failed') {
      failedTotal += 1;
      const reason = classifyFailure(r.error_message);
      const list = byReason.get(reason) ?? [];
      list.push(r);
      byReason.set(reason, list);
    }
  }

  const failures = [...byReason.entries()]
    .map(([reason, list]) => ({ reason, recipients: list }))
    .sort((a, b) => b.recipients.length - a.recipients.length);

  return {
    total: recipients.length,
    engaged: segments.replied.length + segments.read_no_reply.length,
    segments,
    failures,
    failedTotal,
  };
}

/** Phone list for a new broadcast to these recipients, one row per number. */
export function retargetRows(recipients: readonly BroadcastRecipient[]): CsvAudienceRow[] {
  const seen = new Set<string>();
  const rows: CsvAudienceRow[] = [];
  for (const r of recipients) {
    const phone = r.contact?.phone?.trim();
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    rows.push(r.contact?.name ? { phone, name: r.contact.name } : { phone });
  }
  return rows;
}

export const RETARGET_STORAGE_KEY = 'metawox:retarget';

export interface RetargetHandoff {
  label: string;
  fromBroadcast: string;
  rows: CsvAudienceRow[];
}
