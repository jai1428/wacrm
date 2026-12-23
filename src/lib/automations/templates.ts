import type {
  AutomationStepConfig,
  AutomationStepType,
  AutomationTriggerConfig,
  AutomationTriggerType,
} from '@/types'
import { getT } from '@/lib/i18n/translate'

export type TemplateSlug =
  | 'welcome_message'
  | 'out_of_office'
  | 'lead_qualifier'
  | 'follow_up_reminder'
  | 'lead_followup_sequence'
  | 'cart_recovery_sequence'

export interface TemplateStepSeed {
  step_type: AutomationStepType
  step_config: AutomationStepConfig
  branch?: 'yes' | 'no' | null
  /** Index (within this seed list) of the Condition parent, if nested. */
  parent_index?: number | null
}

export interface AutomationTemplateDefinition {
  slug: TemplateSlug
  name: string
  description: string
  trigger_type: AutomationTriggerType
  trigger_config: AutomationTriggerConfig
  steps: TemplateStepSeed[]
  /** Sequence: cancel the remaining steps when the contact replies. */
  stop_on_reply?: boolean
}

const t = getT('StarterAutomations')

/** Comma-separated keyword list from the catalogue → trimmed array. */
function keywords(key: string): string[] {
  return t(key)
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
}

export const AUTOMATION_TEMPLATES: Record<TemplateSlug, AutomationTemplateDefinition> = {
  welcome_message: {
    slug: 'welcome_message',
    name: t('welcome_message.name'),
    description: t('welcome_message.description'),
    // first_inbound_message (added in PR #33) catches both brand-new
    // contacts AND manually-added/imported contacts on their first-ever
    // reply, which is what a user setting up a "welcome" automation
    // almost always wants. new_contact_created would miss the
    // manually-imported case.
    trigger_type: 'first_inbound_message',
    trigger_config: {},
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text: t('welcome_message.text'),
        },
      },
      {
        step_type: 'add_tag',
        step_config: { tag_id: '' },
      },
    ],
  },
  out_of_office: {
    slug: 'out_of_office',
    name: t('out_of_office.name'),
    description: t('out_of_office.description'),
    trigger_type: 'new_message_received',
    trigger_config: {},
    steps: [
      {
        step_type: 'condition',
        step_config: {
          subject: 'time_of_day',
          operand: '18:00-09:00',
        },
      },
      {
        step_type: 'send_message',
        step_config: {
          text: t('out_of_office.text'),
        },
        parent_index: 0,
        branch: 'yes',
      },
    ],
  },
  lead_qualifier: {
    slug: 'lead_qualifier',
    name: t('lead_qualifier.name'),
    description: t('lead_qualifier.description'),
    trigger_type: 'keyword_match',
    trigger_config: {
      keywords: keywords('lead_qualifier.keywords'),
      match_type: 'contains',
    },
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text: t('lead_qualifier.text'),
        },
      },
      {
        step_type: 'wait',
        step_config: { amount: 10, unit: 'minutes' },
      },
      {
        step_type: 'assign_conversation',
        step_config: { mode: 'round_robin' },
      },
    ],
  },
  follow_up_reminder: {
    slug: 'follow_up_reminder',
    name: t('follow_up_reminder.name'),
    description: t('follow_up_reminder.description'),
    trigger_type: 'new_message_received',
    trigger_config: {},
    // A newer message from the contact cancels the earlier nudge, and 23
    // hours keeps the free-text nudge inside WhatsApp's 24-hour window.
    stop_on_reply: true,
    steps: [
      {
        step_type: 'wait',
        step_config: { amount: 23, unit: 'hours' },
      },
      {
        step_type: 'send_message',
        step_config: {
          text: t('follow_up_reminder.text'),
        },
      },
    ],
  },
  // Sequences (#14). Follow-ups after a day or more must be approved
  // templates, so those steps start with an empty template for the user
  // to pick; activation validation insists on one.
  lead_followup_sequence: {
    slug: 'lead_followup_sequence',
    name: 'Lead follow-up sequence',
    description:
      'Greets a new lead, then follows up after 1 and 3 days with templates. Stops as soon as they reply.',
    trigger_type: 'first_inbound_message',
    trigger_config: {},
    stop_on_reply: true,
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text: 'Thanks for reaching out! Tell us what you are looking for and we will help you right away.',
        },
      },
      { step_type: 'wait', step_config: { amount: 1, unit: 'days' } },
      { step_type: 'send_template', step_config: { template_name: '', variables: {} } },
      { step_type: 'wait', step_config: { amount: 2, unit: 'days' } },
      { step_type: 'send_template', step_config: { template_name: '', variables: {} } },
    ],
  },
  cart_recovery_sequence: {
    slug: 'cart_recovery_sequence',
    name: 'Abandoned cart sequence',
    description:
      'When a contact gets your "cart" tag, sends a reminder, then an offer a day later. Stops if they reply.',
    trigger_type: 'tag_added',
    trigger_config: { tag_id: '' },
    stop_on_reply: true,
    steps: [
      { step_type: 'send_template', step_config: { template_name: '', variables: {} } },
      { step_type: 'wait', step_config: { amount: 1, unit: 'days' } },
      { step_type: 'send_template', step_config: { template_name: '', variables: {} } },
    ],
  },
}

export function getTemplate(slug: string): AutomationTemplateDefinition | null {
  return AUTOMATION_TEMPLATES[slug as TemplateSlug] ?? null
}
