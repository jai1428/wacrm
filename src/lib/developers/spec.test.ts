import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { API_SCOPES } from '@/lib/api-keys/scopes';
import { WEBHOOK_EVENTS } from '@/lib/webhooks/events';
import { buildSignatureHeader } from '@/lib/webhooks/sign';
import { ENDPOINTS, ENDPOINT_GROUPS, EVENTS, SCOPES, examplePath } from './spec';
import { SNIPPET_LANGUAGES, buildSnippet, requestUrl } from './snippets';
import { buildOpenApi, buildPostmanCollection } from './openapi';

const V1 = join(process.cwd(), 'src/app/api/v1');

/** Every exported HTTP handler under src/app/api/v1, as "METHOD /path". */
function routeHandlers(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === 'route.ts') {
        const src = readFileSync(full, 'utf8');
        const path = full
          .slice(V1.length, -'/route.ts'.length)
          .replace(/\[(\w+)\]/g, '{$1}') || '/';
        for (const m of src.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g)) {
          out.push(`${m[1]} ${path}`);
        }
      }
    }
  };
  walk(V1);
  return out.sort();
}

describe('developer spec', () => {
  it('describes every public API route and nothing more', () => {
    const described = ENDPOINTS.map((e) => `${e.method} ${e.path}`).sort();
    expect(described).toEqual(routeHandlers());
  });

  it('has unique ids and a known group for every endpoint', () => {
    const ids = ENDPOINTS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(ENDPOINT_GROUPS.map((g) => g.id));
    for (const e of ENDPOINTS) expect(groups.has(e.group)).toBe(true);
  });

  it('checks the scope each route really requires', () => {
    for (const e of ENDPOINTS) {
      const file = join(V1, e.path.replace(/\{(\w+)\}/g, '[$1]'), 'route.ts');
      const src = readFileSync(file, 'utf8');
      const fn = src.split(new RegExp(`export async function ${e.method}\\b`))[1].split('export async function')[0];
      if (e.scope) expect(fn, `${e.method} ${e.path}`).toContain(`'${e.scope}'`);
      else expect(fn).toMatch(/requireApiKey\(request\)/);
    }
  });

  it('fills every path parameter in examples', () => {
    for (const e of ENDPOINTS) expect(examplePath(e)).not.toMatch(/[{}]/);
  });

  it('lists all scopes and events from the API constants', () => {
    expect(SCOPES.map((s) => s.scope)).toEqual([...API_SCOPES]);
    expect(EVENTS.map((e) => e.event)).toEqual([...WEBHOOK_EVENTS]);
  });

  it('only sends example bodies with fields the endpoint accepts', () => {
    for (const e of ENDPOINTS) {
      if (!e.bodyExample) continue;
      const allowed = new Set((e.body ?? []).map((f) => f.name));
      for (const key of Object.keys(e.bodyExample)) expect(allowed.has(key), `${e.id}.${key}`).toBe(true);
      for (const f of e.body ?? []) if (f.required) expect(e.bodyExample).toHaveProperty(f.name);
    }
  });
});

describe('snippets', () => {
  const base = 'https://metawox.com/';

  it('builds the full URL without a double slash', () => {
    const me = ENDPOINTS.find((e) => e.id === 'get-me')!;
    expect(requestUrl(base, me)).toBe('https://metawox.com/api/v1/me');
  });

  it('produces code for every endpoint and language', () => {
    for (const e of ENDPOINTS) {
      for (const { id } of SNIPPET_LANGUAGES) {
        const code = buildSnippet(id, e, base);
        expect(code).toContain(requestUrl(base, e));
        if (e.bodyExample && e.method !== 'GET') {
          expect(code).toContain(String(Object.keys(e.bodyExample)[0]));
        }
      }
    }
  });

  it('curl body is valid JSON after shell unquoting', () => {
    const send = ENDPOINTS.find((e) => e.id === 'send-message')!;
    const code = buildSnippet('curl', send, base);
    const quoted = code.split("-d '")[1].replace(/'$/, '').replace(/'\\''/g, "'");
    expect(JSON.parse(quoted)).toEqual(send.bodyExample);
    expect(code).toContain('-X POST');
  });

  it('uses the method in Python and PHP', () => {
    const del = ENDPOINTS.find((e) => e.id === 'delete-webhook')!;
    expect(buildSnippet('python', del, base)).toContain('requests.delete(');
    expect(buildSnippet('php', del, base)).toContain("CURLOPT_CUSTOMREQUEST => 'DELETE'");
    expect(buildSnippet('node', del, base)).not.toContain('body:');
  });

  it('documents the same signature scheme the server uses', () => {
    const header = buildSignatureHeader('{"a":1}', 'whsec_test', 1700000000);
    const expected = createHmac('sha256', 'whsec_test').update('1700000000.{"a":1}').digest('hex');
    expect(header).toBe(`t=1700000000,v1=${expected}`);
  });
});

describe('OpenAPI and Postman', () => {
  const doc = buildOpenApi('https://metawox.com') as {
    paths: Record<string, Record<string, { operationId: string; responses: Record<string, unknown> }>>;
    servers: { url: string }[];
    webhooks: Record<string, unknown>;
  };

  it('has one operation per endpoint with unique operation ids', () => {
    const ops = Object.values(doc.paths).flatMap((p) => Object.values(p));
    expect(ops).toHaveLength(ENDPOINTS.length);
    const ids = ops.map((o) => o.operationId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(doc.servers[0].url).toBe('https://metawox.com/api/v1');
  });

  it('documents the success status for each endpoint', () => {
    for (const e of ENDPOINTS) {
      expect(doc.paths[e.path][e.method.toLowerCase()].responses).toHaveProperty(String(e.status));
    }
  });

  it('lists the webhook events', () => {
    expect(Object.keys(doc.webhooks)).toEqual([...WEBHOOK_EVENTS]);
  });

  it('builds a Postman collection with every request', () => {
    const col = buildPostmanCollection('https://metawox.com') as { item: { item: unknown[] }[]; variable: { key: string; value: string }[] };
    expect(col.item.flatMap((g) => g.item)).toHaveLength(ENDPOINTS.length);
    expect(col.variable.find((v) => v.key === 'apiKey')?.value).toBe('');
    expect(JSON.stringify(col)).not.toContain('wacrm_live_');
  });
});
