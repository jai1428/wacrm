import type { ContactEvent } from '@/types';

export type FollowUpBucket = 'overdue' | 'today' | 'upcoming';

/** Start and end of the local day containing `now`. */
export function dayBounds(now: Date = new Date()): { start: Date; end: Date } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

export function followUpBucket(at: string | null | undefined, now: Date = new Date()): FollowUpBucket | null {
  if (!at) return null;
  const t = new Date(at).getTime();
  if (Number.isNaN(t)) return null;
  const { start, end } = dayBounds(now);
  if (t < start.getTime()) return 'overdue';
  if (t < end.getTime()) return t <= now.getTime() ? 'overdue' : 'today';
  return 'upcoming';
}

/** Quick picks for the next follow-up, at a sensible local time. */
export function followUpPresets(now: Date = new Date()): { label: string; at: Date }[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const inHours = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  inHours.setSeconds(0, 0);
  const nextMonday = (() => {
    const d = at(1, 10);
    while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
    return d;
  })();
  return [
    { label: 'In 2 hours', at: inHours },
    { label: 'Tomorrow 10 AM', at: at(1, 10) },
    { label: 'In 3 days', at: at(3, 10) },
    { label: 'Next Monday', at: nextMonday },
  ];
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp message',
  whatsapp_ad: 'Click-to-WhatsApp ad',
  link: 'Short link or QR code',
  manual: 'Added by a teammate',
  import: 'Imported',
  api: 'API',
  broadcast_csv: 'Broadcast file',
  integration: 'Integration (webhook)',
  website_chat: 'Website chat',
  instagram: 'Instagram',
  messenger: 'Messenger',
  instagram_comment: 'Instagram comment',
  facebook_comment: 'Facebook comment',
  facebook_lead_form: 'Facebook lead form',
  instagram_lead_form: 'Instagram lead form',
};

/** Sources people can filter by, in the order they are listed. */
export const LEAD_SOURCES = ['whatsapp', 'whatsapp_ad', 'instagram', 'instagram_comment', 'messenger', 'facebook_comment', 'facebook_lead_form', 'instagram_lead_form', 'link', 'manual', 'import', 'api', 'integration', 'website_chat'] as const;

export function leadSourceLabel(source: string | null | undefined): string {
  if (!source) return 'Unknown';
  return SOURCE_LABELS[source] ?? source.replace(/_/g, ' ');
}

/** One line describing a history event. `actor` is the teammate's name, if any. */
export function describeEvent(e: Pick<ContactEvent, 'kind' | 'detail'>, actor?: string | null): string {
  const d = e.detail ?? {};
  const str = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  // "Jai added a note" with a name, "Added a note" without one.
  const by = (verb: string) => (actor ? `${actor} ${verb}` : verb.charAt(0).toUpperCase() + verb.slice(1));
  switch (e.kind) {
    case 'created':
      return `Lead created from ${leadSourceLabel(str('source'))}${str('ad') ? ` (${str('ad')})` : ''}`;
    case 'disposition':
      return str('to')
        ? `${by('set disposition to')} ${str('to')}${str('from') ? ` (was ${str('from')})` : ''}`
        : by('cleared the disposition');
    case 'follow_up': {
      const at = str('at');
      if (!at) return by('cleared the follow-up');
      const when = new Date(at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
      return `${by('set a follow-up for')} ${when}${str('note') ? `: ${str('note')}` : ''}`;
    }
    case 'note':
      return `${by('added a note')}: ${str('text')}`;
    case 'assigned':
      return str('to') ? `Assigned to ${str('to')}` : 'Unassigned';
    case 'tag_added':
      return `${by('added tag')} ${str('tag')}`;
    case 'tag_removed':
      return `${by('removed tag')} ${str('tag')}`;
    case 'first_reply':
      return by('sent the first reply');
    case 'link':
      return `Came from the short link ${str('label') || str('slug')}`;
    case 'form_sent':
      return `${by('sent the form')} ${str('form')}`;
    case 'form_submitted':
      return `Filled in the form ${str('form')}`;
    case 'ad_click':
      return `Came back from an ad${str('ad') ? `: ${str('ad')}` : ''}`;
    case 'social_comment':
      return `Came to WhatsApp from a ${str('channel') === 'facebook' ? 'Facebook' : 'Instagram'} comment${str('post') ? ` on "${str('post')}"` : ''}`;
    case 'lead_form':
      return `Filled in the ${str('platform') === 'instagram' ? 'Instagram' : 'Facebook'} lead form${str('form') ? ` "${str('form')}"` : ''}${str('campaign') ? ` (${str('campaign')})` : ''}`;
    default:
      return e.kind.replace(/_/g, ' ');
  }
}
