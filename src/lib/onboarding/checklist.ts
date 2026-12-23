/**
 * The home-screen setup checklist (roadmap #19): what a new business
 * should do first, grouped as Capture → Nurture → Convert. Done flags
 * come from the setup_progress() database function (migration 085).
 */

export type StepId =
  | 'whatsapp'
  | 'contacts'
  | 'fields'
  | 'link'
  | 'template'
  | 'reopen'
  | 'broadcast'
  | 'automation'
  | 'pipeline'
  | 'outcome'
  | 'teammate'
  | 'routing';

export interface ChecklistStep {
  id: StepId;
  title: string;
  why: string;
  action: string;
  href: string;
  /** Help article with the details. */
  help: string;
}

export interface ChecklistGroup {
  id: 'capture' | 'nurture' | 'convert';
  title: string;
  summary: string;
  steps: ChecklistStep[];
}

export const CHECKLIST: ChecklistGroup[] = [
  {
    id: 'capture',
    title: 'Capture',
    summary: 'Get leads coming in on WhatsApp',
    steps: [
      { id: 'whatsapp', title: 'Connect your WhatsApp number', why: 'Every chat, broadcast and automation runs through it.', action: 'Connect', href: '/settings?tab=whatsapp', help: 'connect-whatsapp' },
      { id: 'contacts', title: 'Add or import your contacts', why: 'Bring in the leads and customers you already have.', action: 'Add contacts', href: '/contacts', help: 'import-contacts' },
      { id: 'fields', title: 'Set up the details you track', why: 'Budget, course, appointment: the fields your business needs.', action: 'Set up fields', href: '/settings?tab=fields', help: 'custom-fields' },
      { id: 'link', title: 'Create a WhatsApp link or QR code', why: 'Put it on your ads, posters and website so people message you.', action: 'Create a link', href: '/settings?tab=links', help: 'links-and-qr' },
    ],
  },
  {
    id: 'nurture',
    title: 'Nurture',
    summary: 'Stay in touch without typing every message',
    steps: [
      { id: 'template', title: 'Get a message template approved', why: 'Needed to message people first, or after 24 hours of silence.', action: 'Create a template', href: '/settings?tab=templates', help: 'templates' },
      { id: 'reopen', title: 'Choose your "reopen chat" template', why: 'Restart a quiet chat in one click from the inbox.', action: 'Choose template', href: '/settings?tab=inbox', help: 'reopen-chat' },
      { id: 'broadcast', title: 'Send your first broadcast', why: 'Reach a whole segment with one approved template.', action: 'New broadcast', href: '/broadcasts/new', help: 'broadcasts' },
      { id: 'automation', title: 'Turn on an automation or flow', why: 'Greet new leads and follow up automatically.', action: 'Open automations', href: '/automations', help: 'automations-and-flows' },
    ],
  },
  {
    id: 'convert',
    title: 'Convert',
    summary: 'Turn conversations into sales',
    steps: [
      { id: 'outcome', title: 'Mark a lead\'s outcome', why: 'Interested, Call back, Converted: see where each lead stands.', action: 'Open contacts', href: '/contacts', help: 'lead-tracking' },
      { id: 'pipeline', title: 'Add your first deal', why: 'Track what each sale is worth as it moves through stages.', action: 'Open pipelines', href: '/pipelines', help: 'pipelines' },
      { id: 'teammate', title: 'Invite a teammate', why: 'Share the inbox and hand chats to the right person.', action: 'Invite', href: '/settings?tab=members', help: 'team-and-roles' },
      { id: 'routing', title: 'Turn on auto-assign', why: 'New chats go to your agents in turn, so no lead waits.', action: 'Set up routing', href: '/settings?tab=routing', help: 'team-and-roles' },
    ],
  },
];

export type SetupFlags = Partial<Record<StepId, boolean>>;

export const ALL_STEPS: ChecklistStep[] = CHECKLIST.flatMap((g) => g.steps);

export function checklistProgress(flags: SetupFlags) {
  const done = ALL_STEPS.filter((s) => flags[s.id]).length;
  const next = ALL_STEPS.find((s) => !flags[s.id]) ?? null;
  return { done, total: ALL_STEPS.length, complete: done === ALL_STEPS.length, next };
}

/** Steps finished in one group. */
export function groupProgress(group: ChecklistGroup, flags: SetupFlags) {
  const done = group.steps.filter((s) => flags[s.id]).length;
  return { done, total: group.steps.length };
}
