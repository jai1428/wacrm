// ============================================================
// Developer portal (roadmap #42): one description of the public API.
//
// The /developers pages, the OpenAPI file and the Postman collection
// are all built from this file, so they can't drift apart. Scopes and
// webhook events come from the same constants the API itself checks.
// When an endpoint changes, change it here too; spec.test.ts checks
// that every route under src/app/api/v1 is described.
// ============================================================

import { API_SCOPES, SCOPE_DESCRIPTIONS, type ApiScope } from '@/lib/api-keys/scopes';
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_DESCRIPTIONS,
  type WebhookEvent,
} from '@/lib/webhooks/events';
import { API_KEY_PREFIX } from '@/lib/api-keys/keys';

export const API_BASE_PATH = '/api/v1';
export const EXAMPLE_KEY = `${API_KEY_PREFIX}xxxxxxxxxxxxxxxxxxxxxxxx`;
export const RATE_LIMIT_PER_MINUTE = 120;
export const PAGE_SIZE_DEFAULT = 50;
export const PAGE_SIZE_MAX = 100;

export type FieldType = 'string' | 'integer' | 'boolean' | 'array' | 'object';

export interface Field {
  name: string;
  type: FieldType;
  required?: boolean;
  description: string;
  /** For arrays of simple values. */
  items?: 'string' | 'object';
  enum?: readonly string[];
}

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface Endpoint {
  /** Stable id, used for anchors and operationId. */
  id: string;
  group: EndpointGroupId;
  method: HttpMethod;
  /** Path below the base, with {params}: '/contacts/{id}'. */
  path: string;
  title: string;
  scope: ApiScope | null;
  summary: string;
  notes?: string[];
  pathParams?: Field[];
  query?: Field[];
  body?: Field[];
  bodyExample?: Record<string, unknown>;
  /** Example values for path params in snippets. */
  pathExample?: Record<string, string>;
  status: number;
  responseExample: unknown;
  /** Extra error codes beyond the common ones. */
  errors?: { status: number; code: string; when: string }[];
  paginated?: boolean;
}

export type EndpointGroupId = 'account' | 'messages' | 'contacts' | 'conversations' | 'broadcasts' | 'webhooks';

export const ENDPOINT_GROUPS: { id: EndpointGroupId; title: string; blurb: string }[] = [
  { id: 'account', title: 'Account', blurb: 'Check a key and see what it can do.' },
  { id: 'messages', title: 'Messages', blurb: 'Send WhatsApp messages: text, media and approved templates.' },
  { id: 'contacts', title: 'Contacts', blurb: 'Find, create and update the people you talk to.' },
  { id: 'conversations', title: 'Conversations', blurb: 'Read chats and their message history.' },
  { id: 'broadcasts', title: 'Broadcasts', blurb: 'Send an approved template to up to 1,000 people per call.' },
  { id: 'webhooks', title: 'Webhooks', blurb: 'Tell Metawox where to send events as they happen.' },
];

const ID = '3f6c2a1e-8b4d-4c1a-9e2f-5d7a0b1c2d3e';
const CONTACT_ID = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const CONV_ID = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

const contactExample = {
  id: CONTACT_ID,
  phone: '+919812345678',
  name: 'Priya Sharma',
  email: 'priya@example.com',
  company: 'Sharma Traders',
  avatar_url: null,
  tags: [{ id: ID, name: 'vip', color: '#3b82f6' }],
  referral_source: null,
  referral_received_at: null,
  created_at: '2026-12-20T09:15:00.000Z',
  updated_at: '2026-12-24T11:02:00.000Z',
};

const conversationExample = {
  id: CONV_ID,
  contact_id: CONTACT_ID,
  status: 'open',
  assigned_agent_id: null,
  last_message_text: 'Is my order shipped?',
  last_message_at: '2026-12-24T11:02:00.000Z',
  unread_count: 1,
  created_at: '2026-12-20T09:15:00.000Z',
  updated_at: '2026-12-24T11:02:00.000Z',
  contact: {
    id: CONTACT_ID,
    phone: '+919812345678',
    name: 'Priya Sharma',
    email: 'priya@example.com',
    company: 'Sharma Traders',
    tags: [{ id: ID, name: 'vip', color: '#3b82f6' }],
  },
};

const webhookExample = {
  id: ID,
  url: 'https://example.com/hooks/metawox',
  events: ['message.received'],
  is_active: true,
  last_delivery_at: '2026-12-24T11:05:00.000Z',
  failure_count: 0,
  created_at: '2026-12-24T11:02:00.000Z',
};

const pageQuery: Field[] = [
  { name: 'limit', type: 'integer', description: `Results per page, 1–${PAGE_SIZE_MAX}. Default ${PAGE_SIZE_DEFAULT}.` },
  { name: 'cursor', type: 'string', description: 'The meta.next_cursor value from the previous page. Pass it back unchanged.' },
];

const idParam = (what: string): Field[] => [
  { name: 'id', type: 'string', required: true, description: `The ${what} id (a UUID).` },
];

export const ENDPOINTS: Endpoint[] = [
  {
    id: 'get-me',
    group: 'account',
    method: 'GET',
    path: '/me',
    title: 'Check a key',
    scope: null,
    summary: 'Returns the workspace the key belongs to and the scopes it has. Needs no scope, so any working key can call it.',
    status: 200,
    responseExample: {
      data: {
        account: { id: ID, name: 'Sharma Traders' },
        key: { id: ID, scopes: ['messages:send', 'contacts:read'] },
      },
    },
  },
  {
    id: 'send-message',
    group: 'messages',
    method: 'POST',
    path: '/messages',
    title: 'Send a message',
    scope: 'messages:send',
    summary:
      'Sends a WhatsApp message to a phone number. Metawox finds or creates the contact and the conversation, then sends.',
    notes: [
      '`to` must start with + and the country code, for example +919812345678. Spaces, dashes and brackets are fine. Numbers without + are refused, because 9812345678 could belong to more than one country.',
      'Free text, media and replies only reach the customer inside WhatsApp’s 24-hour window. Outside it, send an approved template.',
      '`media_url` is a public https link, or an /api/media/… link from one of your own messages.',
      '`name` is used only when this call creates the contact. An existing contact’s name is never changed.',
    ],
    body: [
      { name: 'to', type: 'string', required: true, description: 'Phone number with + and country code.' },
      { name: 'type', type: 'string', description: 'Message kind. Default text.', enum: ['text', 'template', 'image', 'video', 'document', 'audio'] },
      { name: 'text', type: 'string', description: 'Message text, or the caption for media.' },
      { name: 'template', type: 'object', description: 'For type template: { name, language, params }. params is a list of body values in order.' },
      { name: 'media_url', type: 'string', description: 'For media types: link to the file.' },
      { name: 'filename', type: 'string', description: 'For documents: the file name the customer sees.' },
      { name: 'name', type: 'string', description: 'Contact name, used only if the contact is new.' },
      { name: 'reply_to_message_id', type: 'string', description: 'Quote an earlier message in the same conversation.' },
    ],
    bodyExample: {
      to: '+919812345678',
      type: 'template',
      template: { name: 'order_update', language: 'en', params: ['A1023', 'Thursday'] },
    },
    status: 201,
    responseExample: {
      data: {
        message_id: ID,
        whatsapp_message_id: 'wamid.HBgMOTE5ODEyMzQ1Njc4FQIAERgS',
        conversation_id: CONV_ID,
        contact_id: CONTACT_ID,
        contact_created: false,
      },
    },
    errors: [
      { status: 400, code: 'whatsapp_not_configured', when: 'The workspace has no WhatsApp number connected.' },
      { status: 502, code: 'meta_error', when: 'Meta received the message and refused it. The message says why.' },
    ],
  },
  {
    id: 'list-contacts',
    group: 'contacts',
    method: 'GET',
    path: '/contacts',
    title: 'List contacts',
    scope: 'contacts:read',
    summary: 'Lists contacts, newest first.',
    paginated: true,
    query: [
      { name: 'search', type: 'string', description: 'Matches part of the name or phone number.' },
      { name: 'tag', type: 'string', description: 'Only contacts with this tag id.' },
      ...pageQuery,
    ],
    notes: [
      '`referral_source` is where the contact first came from when it was a Click-to-WhatsApp ad or post. It is set once and never overwritten.',
    ],
    status: 200,
    responseExample: { data: [contactExample], meta: { next_cursor: 'eyJjIjoiMjAyNi0xMi0yMCJ9' } },
  },
  {
    id: 'create-contact',
    group: 'contacts',
    method: 'POST',
    path: '/contacts',
    title: 'Create a contact',
    scope: 'contacts:write',
    summary:
      'Creates a contact, or returns the existing one with the same phone number. A new contact answers 201, an existing one 200.',
    notes: [
      'For an existing contact, name, email and company stay as they are and the tags you send are added. Use Update a contact to change them.',
    ],
    body: [
      { name: 'phone', type: 'string', required: true, description: 'Phone number with + and country code.' },
      { name: 'name', type: 'string', description: 'Full name.' },
      { name: 'email', type: 'string', description: 'Email address.' },
      { name: 'company', type: 'string', description: 'Company name.' },
      { name: 'tags', type: 'array', items: 'string', description: 'Tag names. Missing tags are created.' },
    ],
    bodyExample: { phone: '+919812345678', name: 'Priya Sharma', tags: ['website lead'] },
    status: 201,
    responseExample: { data: contactExample },
  },
  {
    id: 'get-contact',
    group: 'contacts',
    method: 'GET',
    path: '/contacts/{id}',
    title: 'Get a contact',
    scope: 'contacts:read',
    summary: 'Reads one contact. A contact from another workspace answers 404.',
    pathParams: idParam('contact'),
    pathExample: { id: CONTACT_ID },
    status: 200,
    responseExample: { data: contactExample },
  },
  {
    id: 'update-contact',
    group: 'contacts',
    method: 'PATCH',
    path: '/contacts/{id}',
    title: 'Update a contact',
    scope: 'contacts:write',
    summary: 'Changes only the fields you send. Sending tags replaces all of the contact’s tags.',
    pathParams: idParam('contact'),
    pathExample: { id: CONTACT_ID },
    body: [
      { name: 'name', type: 'string', description: 'Full name.' },
      { name: 'email', type: 'string', description: 'Email address.' },
      { name: 'company', type: 'string', description: 'Company name.' },
      { name: 'tags', type: 'array', items: 'string', description: 'The complete list of tag names.' },
    ],
    bodyExample: { company: 'Sharma Traders Pvt Ltd', tags: ['vip', 'repeat buyer'] },
    status: 200,
    responseExample: { data: contactExample },
  },
  {
    id: 'list-conversations',
    group: 'conversations',
    method: 'GET',
    path: '/conversations',
    title: 'List conversations',
    scope: 'conversations:read',
    summary: 'Lists conversations, newest first, each with its contact and tags.',
    paginated: true,
    query: [
      { name: 'status', type: 'string', description: 'Only conversations in this state.', enum: ['open', 'pending', 'closed'] },
      { name: 'contact_id', type: 'string', description: 'Only this contact’s conversation.' },
      ...pageQuery,
    ],
    status: 200,
    responseExample: { data: [conversationExample], meta: { next_cursor: null } },
  },
  {
    id: 'get-conversation',
    group: 'conversations',
    method: 'GET',
    path: '/conversations/{id}',
    title: 'Get a conversation',
    scope: 'conversations:read',
    summary: 'Reads one conversation. A conversation from another workspace answers 404.',
    pathParams: idParam('conversation'),
    pathExample: { id: CONV_ID },
    status: 200,
    responseExample: { data: conversationExample },
  },
  {
    id: 'list-messages',
    group: 'conversations',
    method: 'GET',
    path: '/conversations/{id}/messages',
    title: 'List a conversation’s messages',
    scope: 'messages:read',
    summary: 'Lists the messages in a conversation, newest first, with direction and delivery status.',
    notes: [
      'Files have a `media_url` like /api/media/… on metawox.com. Fetch it with the same Authorization header; it redirects to a private link that works for 15 minutes.',
    ],
    paginated: true,
    pathParams: idParam('conversation'),
    pathExample: { id: CONV_ID },
    query: pageQuery,
    status: 200,
    responseExample: {
      data: [
        {
          id: ID,
          conversation_id: CONV_ID,
          direction: 'inbound',
          sender_type: 'customer',
          content_type: 'text',
          content_text: 'Is my order shipped?',
          media_url: null,
          template_name: null,
          whatsapp_message_id: 'wamid.HBgMOTE5ODEyMzQ1Njc4FQIAEhgU',
          status: 'read',
          reply_to_message_id: null,
          interactive_reply_id: null,
          created_at: '2026-12-24T11:02:00.000Z',
        },
      ],
      meta: { next_cursor: 'eyJjIjoiMjAyNi0xMi0yNCJ9' },
    },
  },
  {
    id: 'create-broadcast',
    group: 'broadcasts',
    method: 'POST',
    path: '/broadcasts',
    title: 'Send a broadcast',
    scope: 'broadcasts:send',
    summary:
      'Sends an approved template to a list of numbers. The call returns at once and sending continues in the background; check progress with Get a broadcast.',
    notes: [
      'Up to 1,000 recipients per call. Split bigger lists.',
      'Numbers without + and a country code are skipped and counted as rejected. The same person listed twice gets one message and is counted under duplicates.',
      'Each delivered template uses Meta’s charge plus the Metawox fee from your message wallet.',
    ],
    body: [
      { name: 'name', type: 'string', required: true, description: 'A name you’ll recognise in the Broadcasts page.' },
      { name: 'template_name', type: 'string', required: true, description: 'An approved template’s name.' },
      { name: 'template_language', type: 'string', required: true, description: 'The template’s language code, for example en or hi.' },
      { name: 'recipients', type: 'array', items: 'object', required: true, description: 'List of { to, params }. params fills the template’s body values for that person.' },
    ],
    bodyExample: {
      name: 'Diwali offer',
      template_name: 'festive_offer',
      template_language: 'en',
      recipients: [
        { to: '+919812345678', params: ['Priya'] },
        { to: '+919876543210', params: ['Rahul'] },
      ],
    },
    status: 202,
    responseExample: {
      data: { broadcast_id: ID, status: 'sending', total_recipients: 2, accepted: 2, rejected: 0, duplicates: 0 },
    },
  },
  {
    id: 'get-broadcast',
    group: 'broadcasts',
    method: 'GET',
    path: '/broadcasts/{id}',
    title: 'Get a broadcast',
    scope: 'broadcasts:send',
    summary: 'Status and counts. status moves from sending to sent; delivered and read counts keep rising as WhatsApp reports them.',
    pathParams: idParam('broadcast'),
    pathExample: { id: ID },
    status: 200,
    responseExample: {
      data: {
        id: ID,
        name: 'Diwali offer',
        template_name: 'festive_offer',
        template_language: 'en',
        status: 'sent',
        total_recipients: 2,
        sent_count: 2,
        delivered_count: 2,
        read_count: 1,
        replied_count: 0,
        failed_count: 0,
        created_at: '2026-12-24T11:02:00.000Z',
        updated_at: '2026-12-24T11:04:00.000Z',
      },
    },
  },
  {
    id: 'create-webhook',
    group: 'webhooks',
    method: 'POST',
    path: '/webhooks',
    title: 'Add a webhook',
    scope: 'webhooks:manage',
    summary: 'Registers an https address to receive events. The answer includes the signing secret once; save it.',
    notes: [
      'The address must be https, must not contain a username or password, and must point to a public server.',
    ],
    body: [
      { name: 'url', type: 'string', required: true, description: 'Your https endpoint.' },
      { name: 'events', type: 'array', items: 'string', required: true, description: 'Events to send.', enum: WEBHOOK_EVENTS },
    ],
    bodyExample: { url: 'https://example.com/hooks/metawox', events: ['message.received', 'message.status_updated'] },
    status: 201,
    responseExample: { data: { ...webhookExample, events: ['message.received', 'message.status_updated'], secret: 'whsec_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' } },
  },
  {
    id: 'list-webhooks',
    group: 'webhooks',
    method: 'GET',
    path: '/webhooks',
    title: 'List webhooks',
    scope: 'webhooks:manage',
    summary: 'Lists your webhook endpoints. Secrets are never returned again.',
    status: 200,
    responseExample: { data: [webhookExample] },
  },
  {
    id: 'get-webhook',
    group: 'webhooks',
    method: 'GET',
    path: '/webhooks/{id}',
    title: 'Get a webhook',
    scope: 'webhooks:manage',
    summary: 'Reads one webhook endpoint.',
    pathParams: idParam('webhook'),
    pathExample: { id: ID },
    status: 200,
    responseExample: { data: webhookExample },
  },
  {
    id: 'update-webhook',
    group: 'webhooks',
    method: 'PATCH',
    path: '/webhooks/{id}',
    title: 'Update a webhook',
    scope: 'webhooks:manage',
    summary: 'Changes the address, the events, or turns it on or off. Turning it back on resets the failure count.',
    pathParams: idParam('webhook'),
    pathExample: { id: ID },
    body: [
      { name: 'url', type: 'string', description: 'New https endpoint.' },
      { name: 'events', type: 'array', items: 'string', description: 'The complete list of events.', enum: WEBHOOK_EVENTS },
      { name: 'is_active', type: 'boolean', description: 'false pauses deliveries; true resumes them.' },
    ],
    bodyExample: { is_active: true },
    status: 200,
    responseExample: { data: webhookExample },
  },
  {
    id: 'delete-webhook',
    group: 'webhooks',
    method: 'DELETE',
    path: '/webhooks/{id}',
    title: 'Delete a webhook',
    scope: 'webhooks:manage',
    summary: 'Removes a webhook endpoint. Deliveries stop at once.',
    pathParams: idParam('webhook'),
    pathExample: { id: ID },
    status: 200,
    responseExample: { data: { id: ID, deleted: true } },
  },
];

export const COMMON_ERRORS: { status: number; code: string; when: string }[] = [
  { status: 400, code: 'bad_request', when: 'Something in the request is missing or not valid. The message says what.' },
  { status: 401, code: 'unauthorized', when: 'The key is missing, mistyped, revoked or expired.' },
  { status: 403, code: 'forbidden', when: 'The key works but lacks the scope this call needs, or your workspace only allows API calls from certain IP addresses.' },
  { status: 404, code: 'not_found', when: 'Nothing with that id in your workspace.' },
  { status: 429, code: 'rate_limited', when: `More than ${RATE_LIMIT_PER_MINUTE} calls in a minute with this key. Wait for Retry-After seconds.` },
  { status: 500, code: 'internal', when: 'Something failed on our side. Try again; if it keeps happening, contact us.' },
  { status: 503, code: 'unavailable', when: 'The key couldn’t be checked just now. Try again in a moment.' },
];

export const SCOPES: { scope: ApiScope; description: string }[] = API_SCOPES.map((scope) => ({
  scope,
  description: SCOPE_DESCRIPTIONS[scope],
}));

export const EVENT_EXAMPLES: Record<WebhookEvent, Record<string, unknown>> = {
  'message.received': {
    conversation_id: CONV_ID,
    contact_id: CONTACT_ID,
    whatsapp_message_id: 'wamid.HBgMOTE5ODEyMzQ1Njc4FQIAEhgU',
    content_type: 'text',
    text: 'Is my order shipped?',
  },
  'message.status_updated': {
    whatsapp_message_id: 'wamid.HBgMOTE5ODEyMzQ1Njc4FQIAERgS',
    conversation_id: CONV_ID,
    status: 'delivered',
  },
  'conversation.created': { conversation_id: CONV_ID, contact_id: CONTACT_ID },
};

export const EVENTS: { event: WebhookEvent; description: string; example: Record<string, unknown> }[] =
  WEBHOOK_EVENTS.map((event) => ({
    event,
    description: WEBHOOK_EVENT_DESCRIPTIONS[event],
    example: EVENT_EXAMPLES[event],
  }));

/** The full delivery body for one event, as your endpoint receives it. */
export function eventEnvelope(event: WebhookEvent): Record<string, unknown> {
  return {
    id: '8f3c1d2e-4b5a-4c6d-9e8f-7a6b5c4d3e2f',
    event,
    occurred_at: '2026-12-24T11:02:00.000Z',
    account_id: '5e4d3c2b-1a09-4f8e-9d7c-6b5a4f3e2d1c',
    data: EVENT_EXAMPLES[event],
  };
}

/** Path with the example values filled in. */
export function examplePath(e: Endpoint): string {
  return e.path.replace(/\{(\w+)\}/g, (_, k: string) => e.pathExample?.[k] ?? `{${k}}`);
}

export function endpointsIn(group: EndpointGroupId): Endpoint[] {
  return ENDPOINTS.filter((e) => e.group === group);
}
