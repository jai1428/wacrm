// OpenAPI 3.1 and Postman v2.1 files for the developer portal (#42),
// built from spec.ts so they always match the pages.

import {
  API_BASE_PATH,
  COMMON_ERRORS,
  ENDPOINT_GROUPS,
  ENDPOINTS,
  EVENTS,
  RATE_LIMIT_PER_MINUTE,
  SCOPES,
  eventEnvelope,
  type Endpoint,
  type Field,
} from './spec';
import { BRAND } from '@/lib/brand'

type Json = Record<string, unknown>;

function fieldSchema(f: Field): Json {
  const s: Json = { type: f.type, description: f.description };
  if (f.enum) {
    if (f.type === 'array') s.items = { type: 'string', enum: [...f.enum] };
    else s.enum = [...f.enum];
  } else if (f.type === 'array') {
    s.items = { type: f.items ?? 'string' };
  }
  return s;
}

function objectSchema(fields: Field[]): Json {
  const required = fields.filter((f) => f.required).map((f) => f.name);
  return {
    type: 'object',
    properties: Object.fromEntries(fields.map((f) => [f.name, fieldSchema(f)])),
    ...(required.length ? { required } : {}),
  };
}

const errorResponse = (description: string): Json => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

function operation(e: Endpoint): Json {
  const parameters = [
    ...(e.pathParams ?? []).map((p) => ({ name: p.name, in: 'path', required: true, description: p.description, schema: fieldSchema(p) })),
    ...(e.query ?? []).map((p) => ({ name: p.name, in: 'query', required: Boolean(p.required), description: p.description, schema: fieldSchema(p) })),
  ];
  const description = [e.summary, ...(e.notes ?? []), e.scope ? `Scope: \`${e.scope}\`.` : 'Needs no scope.'].join('\n\n');
  const responses: Json = {
    [String(e.status)]: {
      description: 'Success',
      content: { 'application/json': { example: e.responseExample } },
    },
    '401': errorResponse('Missing or invalid API key'),
    '429': errorResponse(`Over ${RATE_LIMIT_PER_MINUTE} requests a minute`),
  };
  if (e.scope) responses['403'] = errorResponse('Missing scope or IP not allowed');
  if (e.pathParams?.length) responses['404'] = errorResponse('Not found in your workspace');
  if (e.body?.length || e.query?.length) responses['400'] = errorResponse('Invalid request');
  for (const err of e.errors ?? []) {
    responses[String(err.status)] ??= errorResponse(err.when);
  }
  const op: Json = {
    operationId: e.id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()),
    tags: [ENDPOINT_GROUPS.find((g) => g.id === e.group)?.title ?? e.group],
    summary: e.title,
    description,
    responses,
  };
  if (parameters.length) op.parameters = parameters;
  if (e.body?.length) {
    op.requestBody = {
      required: e.body.some((f) => f.required),
      content: { 'application/json': { schema: objectSchema(e.body), ...(e.bodyExample ? { example: e.bodyExample } : {}) } },
    };
  }
  return op;
}

export function buildOpenApi(baseUrl: string): Json {
  const paths: Record<string, Json> = {};
  for (const e of ENDPOINTS) {
    (paths[e.path] ??= {})[e.method.toLowerCase()] = operation(e);
  }
  return {
    openapi: '3.1.0',
    info: {
      title: `${BRAND.name} API`,
      version: '1.0.0',
      description: [
        `Send WhatsApp messages, manage contacts and conversations, run broadcasts and receive events from your ${BRAND.name} workspace.`,
        `Every request needs an API key from Settings → API keys, sent as \`Authorization: Bearer <key>\`. Keys are limited to ${RATE_LIMIT_PER_MINUTE} requests a minute.`,
        'Scopes: ' + SCOPES.map((s) => `\`${s.scope}\` (${s.description})`).join(', ') + '.',
        `Error codes: ${COMMON_ERRORS.map((e) => `\`${e.code}\``).join(', ')}.`,
      ].join('\n\n'),
      contact: { name: BRAND.name, url: `${baseUrl}/contact` },
    },
    externalDocs: { description: 'Developer portal', url: `${baseUrl}/developers` },
    servers: [{ url: `${baseUrl.replace(/\/+$/, '')}${API_BASE_PATH}` }],
    security: [{ bearerAuth: [] }],
    tags: ENDPOINT_GROUPS.map((g) => ({ name: g.title, description: g.blurb })),
    paths,
    webhooks: Object.fromEntries(
      EVENTS.map((ev) => [
        ev.event,
        {
          post: {
            summary: ev.description,
            description: 'Signed with the X-Wacrm-Signature header: t=<unix seconds>,v1=<HMAC-SHA256 of "t.rawBody" with your secret>.',
            requestBody: { content: { 'application/json': { example: eventEnvelope(ev.event) } } },
            responses: { '200': { description: 'Return any 2xx quickly to acknowledge.' } },
          },
        },
      ])
    ),
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', description: `Your ${BRAND.name} API key` } },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', description: 'Stable code to check in your code.' },
                message: { type: 'string', description: 'Explanation for people; wording may change.' },
              },
              required: ['code', 'message'],
            },
          },
          required: ['error'],
        },
      },
    },
  };
}

export function buildPostmanCollection(baseUrl: string): Json {
  const toPostmanPath = (path: string) => `{{baseUrl}}${path.replace(/\{(\w+)\}/g, ':$1')}`;
  return {
    info: {
      name: `${BRAND.name} API`,
      description: `Set the apiKey variable to a key from Settings → API keys. Guide: ${baseUrl}/developers`,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{apiKey}}', type: 'string' }] },
    variable: [
      { key: 'baseUrl', value: `${baseUrl.replace(/\/+$/, '')}${API_BASE_PATH}` },
      { key: 'apiKey', value: '' },
    ],
    item: ENDPOINT_GROUPS.map((g) => ({
      name: g.title,
      description: g.blurb,
      item: ENDPOINTS.filter((e) => e.group === g.id).map((e) => {
        const raw = toPostmanPath(e.path);
        const request: Json = {
          method: e.method,
          description: [e.summary, e.scope ? `Scope: ${e.scope}` : 'Needs no scope.'].join('\n\n'),
          header: e.body ? [{ key: 'Content-Type', value: 'application/json' }] : [],
          url: {
            raw,
            host: ['{{baseUrl}}'],
            path: e.path.split('/').filter(Boolean).map((seg) => seg.replace(/\{(\w+)\}/g, ':$1')),
            ...(e.pathParams?.length
              ? { variable: e.pathParams.map((p) => ({ key: p.name, value: e.pathExample?.[p.name] ?? '', description: p.description })) }
              : {}),
            ...(e.query?.length
              ? { query: e.query.map((q) => ({ key: q.name, value: '', description: q.description, disabled: true })) }
              : {}),
          },
        };
        if (e.bodyExample && e.method !== 'GET' && e.method !== 'DELETE') {
          request.body = { mode: 'raw', raw: JSON.stringify(e.bodyExample, null, 2), options: { raw: { language: 'json' } } };
        }
        return { name: e.title, request };
      }),
    })),
  };
}
