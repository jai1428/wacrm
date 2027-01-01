import { BRAND } from "@/lib/brand"
/** One row of the workspace activity log (migration 086). */
export interface ActivityRow {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  details: {
    changed?: string[];
    changes?: Record<string, { from: unknown; to: unknown }>;
    role?: string;
  } | null;
  created_at: string;
}

/** What each kind of record is called in the log, and its filter label. */
export const ACTIVITY_AREAS: Record<string, { noun: string; area: string }> = {
  field: { noun: 'field', area: 'Custom fields' },
  outcome: { noun: 'lead outcome', area: 'Lead outcomes' },
  tag: { noun: 'tag', area: 'Tags' },
  template: { noun: 'template', area: 'Templates' },
  automation: { noun: 'automation', area: 'Automations' },
  flow: { noun: 'flow', area: 'Flows' },
  pipeline: { noun: 'pipeline', area: 'Pipelines' },
  broadcast: { noun: 'broadcast', area: 'Broadcasts' },
  link: { noun: 'short link', area: 'Links' },
  quick_reply: { noun: 'quick reply', area: 'Quick replies' },
  team: { noun: 'team', area: 'Teams & routing' },
  routing: { noun: 'auto-assign settings', area: 'Teams & routing' },
  member: { noun: 'member', area: 'Team members' },
  invitation: { noun: 'invitation', area: 'Team members' },
  whatsapp: { noun: 'WhatsApp connection', area: 'WhatsApp' },
  api_key: { noun: 'API key', area: 'API keys and webhooks' },
  webhook: { noun: 'webhook', area: 'API keys and webhooks' },
  segment: { noun: 'saved segment', area: 'Segments' },
  company: { noun: 'company', area: 'Companies' },
  workspace: { noun: 'workspace settings', area: 'Workspace settings' },
  contact: { noun: 'contact', area: 'Contacts' },
  security: { noun: 'privacy & security settings', area: 'Privacy & security' },
  partner: { noun: 'partner access', area: 'Partner' },
  instagram: { noun: 'Instagram connection', area: 'Instagram' },
  ad_account: { noun: 'ad account', area: 'Ads' },
  lead_ads: { noun: 'lead form', area: 'Lead forms' },
  ai_controls: { noun: 'AI usage limits', area: 'AI usage' },
  ai_usage: { noun: 'AI usage log', area: 'AI usage' },
  report_target: { noun: 'monthly target', area: 'Reports' },
  report_digest: { noun: 'report digest', area: 'Reports' },
  report_settings: { noun: 'report settings', area: 'Reports' },
};

/** Filter options: one per area, each covering one or more record kinds. */
export function activityAreaOptions(): { label: string; types: string[] }[] {
  const byArea = new Map<string, string[]>();
  for (const [type, meta] of Object.entries(ACTIVITY_AREAS)) {
    byArea.set(meta.area, [...(byArea.get(meta.area) ?? []), type]);
  }
  return [...byArea.entries()].map(([label, types]) => ({ label, types })).sort((a, b) => a.label.localeCompare(b.label));
}

const COLUMN_WORDS: Record<string, string> = {
  feature_access: 'who can use AI tools',
  monthly_cap_credits: 'monthly AI limit (credits)',
  monthly: 'monthly target',
  send_hour: 'send time (hour)',
  month_day: 'day of the month',
  time_zone: 'time zone',
  notify: 'notification',
  whatsapp_numbers: 'WhatsApp numbers',
  recipients: 'recipients',
  frequency: 'how often',
  weekday: 'day of the week',
  feature_caps: 'AI limits per tool (credits)',
  person_daily_cap_credits: 'daily AI limit per person (credits)',
  at_cap: 'at the limit',
  field_name: 'name',
  field_type: 'type',
  field_options: 'options',
  is_required: 'required',
  visible_to: 'who can see it',
  show_in_list: 'Contacts column',
  show_in_inbox: 'shown in inbox',
  help_text: 'help text',
  default_value: 'default value',
  is_closed: 'closed outcome',
  is_active: 'on/off',
  trigger_type: 'trigger',
  trigger_config: 'trigger settings',
  body_text: 'message text',
  header_type: 'header',
  footer_text: 'footer',
  content_text: 'text',
  interactive_payload: 'buttons',
  reopen_template_name: 'reopen-chat template',
  reopen_template_language: 'reopen-chat template language',
  default_currency: 'currency',
  scheduled_at: 'schedule',
  revoked_at: 'revoked',
  expires_at: 'expiry',
  phone_number_id: 'phone number ID',
  waba_id: 'business account ID',
  access_token: 'access token',
  verify_token: 'verify token',
  online_only: 'online agents only',
  team_id: 'team',
  disposition_id: 'outcome',
  account_role: 'role',
  require_two_step: '2-step required for everyone',
  ip_rules_enabled: 'allowed IPs on',
  ip_rules: 'allowed IPs',
  ip_rules_for_api_keys: 'allowed IPs for API keys',
  message_retention_days: 'days to keep messages',
  media_retention_days: 'days to keep media',
  deletion_scheduled_for: 'workspace deletion date',
};

export function columnWords(col: string): string {
  return COLUMN_WORDS[col] ?? col.replace(/_/g, ' ');
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v);
}

/** "turned it on", "status draft → active", "renamed from X". */
export function describeChanges(details: ActivityRow['details']): string {
  const changes = details?.changes ?? {};
  const parts: string[] = [];
  for (const [col, { from, to }] of Object.entries(changes)) {
    if (col === 'is_active' || (col === 'enabled' && typeof to === 'boolean')) {
      parts.push(to ? 'turned it on' : 'turned it off');
    } else if (col === 'name' || col === 'field_name' || col === 'label' || col === 'title') {
      parts.push(`renamed from "${show(from)}" to "${show(to)}"`);
    } else {
      parts.push(`${columnWords(col)} ${show(from)} → ${show(to)}`);
    }
  }
  const shown = new Set(Object.keys(changes));
  const others = (details?.changed ?? []).filter((c) => !shown.has(c)).map(columnWords);
  if (others.length) parts.push(`updated ${others.join(', ')}`);
  return parts.join('; ');
}

/** One sentence for a log row, e.g. 'Jai added field "Budget"'. */
export function describeActivity(row: ActivityRow, actorName: string | null): string {
  const who = actorName ?? BRAND.name;
  const noun = ACTIVITY_AREAS[row.entity_type]?.noun ?? row.entity_type.replace(/_/g, ' ');
  const label = row.entity_label ? ` "${row.entity_label}"` : '';
  switch (row.action) {
    case 'created':
      return row.entity_type === 'invitation' ? `${who} invited${label || ' someone'} to the workspace` : `${who} added ${noun}${label}`;
    case 'deleted':
      return row.entity_type === 'invitation' ? `${who} cancelled the invitation${label}` : `${who} deleted ${noun}${label}`;
    case 'updated': {
      const what = describeChanges(row.details);
      return `${who} changed ${noun}${label}${what ? `: ${what}` : ''}`;
    }
    case 'member_joined':
      return `${row.entity_label ?? 'A member'} joined the workspace${row.details?.role ? ` as ${row.details.role}` : ''}`;
    case 'member_left':
      return `${row.entity_label ?? 'A member'} left or was removed from the workspace`;
    case 'role_changed': {
      const c = row.details?.changes?.account_role;
      return `${who} changed ${row.entity_label ?? 'a member'}'s role${c ? ` from ${show(c.from)} to ${show(c.to)}` : ''}`;
    }
    case 'exported':
      return `${who} downloaded a copy of the workspace data`;
    case 'erased':
      return `${who} erased a contact and all their data`;
    default:
      return describePartner(row, who) ?? describeInstagram(row, who) ?? `${who} ${row.action.replace(/_/g, ' ')} ${noun}${label}`;
  }
}

/** Instagram channel (roadmap #35) lines. */
function describeInstagram(row: ActivityRow, who: string): string | null {
  // WhatsApp Calling switch (roadmap #33) lives with the WhatsApp area.
  if (row.entity_type === 'whatsapp' && row.action === 'calling_on') return `${who} turned on WhatsApp Calling`;
  if (row.entity_type === 'whatsapp' && row.action === 'calling_off') return `${who} turned off WhatsApp Calling`;
  if (row.entity_type === 'whatsapp' && row.action === 'calling_changed') return `${who} changed the WhatsApp Calling settings`;
  // Ad spend (roadmap #61).
  if (row.entity_type === 'ad_account' && row.action === 'connected') return `${who} connected the ad account ${row.entity_label ?? ''}`.trimEnd();
  if (row.entity_type === 'ad_account' && row.action === 'disconnected') return `${who} disconnected the ad account ${row.entity_label ?? ''}`.trimEnd();
  // Meta Lead Ads (roadmap #72).
  if (row.entity_type === 'lead_ads' && row.action === 'connected') return `${who} turned on lead forms for the Page ${row.entity_label ?? ''}`.trimEnd();
  if (row.entity_type === 'lead_ads' && row.action === 'form_updated') return `${who} changed the lead form ${row.entity_label ?? ''}`.trimEnd();
  if (row.entity_type === 'lead_ads' && row.action === 'imported') return `${who} imported past leads from ${row.entity_label ?? 'a lead form'}`;
  // Number tools (roadmap #39).
  if (row.entity_type === 'whatsapp' && row.action === 'voice_agent_on') return `${who} turned on the voice AI agent for WhatsApp calls`;
  if (row.entity_type === 'whatsapp' && row.action === 'voice_agent_off') return `${who} turned off the voice AI agent for WhatsApp calls`;
  if (row.entity_type === 'whatsapp' && row.action === 'contact_blocked') return `${who} blocked ${row.entity_label ?? 'a contact'} on WhatsApp`;
  if (row.entity_type === 'whatsapp' && row.action === 'contact_unblocked') return `${who} unblocked ${row.entity_label ?? 'a contact'} on WhatsApp`;
  if (row.entity_type === 'whatsapp' && row.action === 'username_set') return `${who} set the WhatsApp username to ${row.entity_label ?? 'a new name'}`;
  if (row.entity_type === 'whatsapp' && row.action === 'username_removed') return `${who} removed the WhatsApp username`;
  // Messenger channel lines.
  if (row.entity_type === 'messenger') {
    const page = row.entity_label ? `the Facebook Page "${row.entity_label}"` : 'a Facebook Page'
    if (row.action === 'messenger_connected') return `${who} connected ${page} to the inbox (Messenger)`
    if (row.action === 'messenger_disconnected') return `${who} disconnected ${page} from Messenger`
    return null
  }
  if (row.entity_type !== 'instagram') return null;
  const rule = `"${row.entity_label ?? 'comment rule'}"`;
  if (row.action === 'instagram_rule_added') return `${who} added the comment auto-reply ${rule}`;
  if (row.action === 'instagram_rule_changed') return `${who} changed the comment auto-reply ${rule}`;
  if (row.action === 'instagram_rule_removed') return `${who} deleted the comment auto-reply ${rule}`;
  const handle = row.entity_label ? `@${row.entity_label}` : 'Instagram';
  switch (row.action) {
    case 'instagram_connected':
      return `${who} connected ${handle} to the inbox`;
    case 'instagram_disconnected':
      return `${who} disconnected ${handle}`;
    case 'instagram_expired':
      return `The ${handle} connection expired and needs reconnecting`;
    case 'instagram_ai_on':
      return `${who} let the AI agent answer ${handle} messages`;
    case 'instagram_ai_off':
      return `${who} stopped the AI agent answering ${handle} messages`;
    case 'instagram_automations_on':
      return `${who} turned on flows and automations for ${handle}`;
    case 'instagram_automations_off':
      return `${who} turned off flows and automations for ${handle}`;
    default:
      return null;
  }
}

/** Partner hub (roadmap #37) lines, for both the partner and the client. */
function describePartner(row: ActivityRow, who: string): string | null {
  if (row.entity_type !== 'partner') return null;
  const name = row.entity_label ?? 'A partner';
  const d = (row.details ?? {}) as Record<string, unknown>;
  const wallet = d.wallet === 'ai' ? 'AI wallet' : 'message wallet';
  const amount = typeof d.amount === 'string' ? d.amount : 'credit';
  const plan = typeof d.plan === 'string' ? d.plan : 'another';
  switch (row.action) {
    // In the client's log
    case 'partner_created':
      return `${name} set up this workspace and manages it as your partner`;
    case 'partner_requested':
      return `${name} asked to manage this workspace`;
    case 'partner_approved':
      return `${who} let ${name} manage this workspace`;
    case 'partner_declined':
      return `${who} declined ${name}'s request to manage this workspace`;
    case 'partner_removed':
      return `${who} removed ${name} as this workspace's partner`;
    case 'partner_left':
      return `${name} stopped managing this workspace`;
    case 'partner_plan':
      return `${name} moved this workspace to the ${plan} plan`;
    case 'partner_recharged':
      return `${name} added ${amount} to the ${wallet}`;
    // In the partner's log
    case 'client_added':
      return `${who} set up a client workspace "${name}"`;
    case 'client_requested':
      return `${who} asked to manage the workspace of ${name}`;
    case 'client_approved':
      return `"${name}" approved your request to manage their workspace`;
    case 'client_removed':
      return `${who} stopped managing "${name}"`;
    case 'client_left':
      return `"${name}" removed you as their partner`;
    case 'client_plan':
      return `${who} moved "${name}" to the ${plan} plan`;
    case 'client_recharged':
      return `${who} added ${amount} to the ${wallet} of "${name}"`;
    default:
      return null;
  }
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** CSV text for export: time, person, area, item, what happened. */
export function activityCsv(rows: ActivityRow[], nameOf: (userId: string | null) => string | null): string {
  const header = ['Time', 'Person', 'Area', 'Item', 'What happened'];
  const lines = rows.map((r) =>
    [
      new Date(r.created_at).toISOString(),
      nameOf(r.actor_user_id) ?? BRAND.name,
      ACTIVITY_AREAS[r.entity_type]?.area ?? r.entity_type,
      r.entity_label ?? '',
      describeActivity(r, nameOf(r.actor_user_id)),
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...lines].join('\r\n');
}
