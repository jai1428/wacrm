import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock, CodeTabs } from "@/components/developers/code";
import { DocSection, DocTable, InlineCode } from "@/components/developers/parts";
import { SITE_URL } from "@/content/marketing";
import {
  API_BASE_PATH,
  COMMON_ERRORS,
  ENDPOINTS,
  EXAMPLE_KEY,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  RATE_LIMIT_PER_MINUTE,
  SCOPES,
} from "@/lib/developers/spec";
import { API_KEY_PREFIX } from "@/lib/api-keys/keys";
import { SNIPPET_LANGUAGES, buildSnippet, type SnippetLanguage } from "@/lib/developers/snippets";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Developer portal: ${BRAND.name} WhatsApp API`,
  description:
    `Send WhatsApp messages, manage contacts and receive events with the ${BRAND.name} REST API. API keys, scopes, code examples in curl, Node.js, Python and PHP, OpenAPI and Postman files.`,
  alternates: { canonical: `${SITE_URL}/developers` },
};

function snippetsFor(id: string): Record<SnippetLanguage, string> {
  const e = ENDPOINTS.find((x) => x.id === id)!;
  return Object.fromEntries(SNIPPET_LANGUAGES.map((l) => [l.id, buildSnippet(l.id, e, SITE_URL)])) as Record<SnippetLanguage, string>;
}

export default function DevelopersPage() {
  return (
    <div className="space-y-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Build on {BRAND.name}</h1>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Send WhatsApp messages from your own systems, keep contacts in step with your CRM or ERP, and
          get events the moment a customer writes. One REST API, scoped keys, signed webhooks.
        </p>
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">API address</dt>
            <dd className="mt-1 font-mono">{SITE_URL}{API_BASE_PATH}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Format</dt>
            <dd className="mt-1">JSON over HTTPS, keys in the Authorization header</dd>
          </div>
        </dl>
      </header>

      <DocSection id="quick-start" title="Quick start">
        <ol className="space-y-8">
          <li className="space-y-3">
            <h3 className="font-semibold">1. Create an API key</h3>
            <p className="leading-7">
              In {BRAND.name}, open <strong>Settings → API keys</strong> and choose <strong>New API key</strong>. Give
              it a name after what will use it, tick only the scopes it needs, and copy the key. It is shown once;
              {BRAND.name} keeps only a fingerprint of it. Owners and admins can create keys.
            </p>
          </li>
          <li className="space-y-3">
            <h3 className="font-semibold">2. Check the key works</h3>
            <p className="leading-7">Save it as the environment variable <InlineCode>METAWOX_API_KEY</InlineCode>, then:</p>
            <CodeTabs title="Check a key" snippets={snippetsFor("get-me")} />
          </li>
          <li className="space-y-3">
            <h3 className="font-semibold">3. Send your first message</h3>
            <p className="leading-7">
              Outside WhatsApp’s 24-hour reply window you can only send an approved template, so most first
              messages are templates. Swap in one of your own from <strong>Templates</strong>.
            </p>
            <CodeTabs title="Send a message" snippets={snippetsFor("send-message")} />
          </li>
        </ol>
        <p className="leading-7">
          Next: browse every call in the <Link href="/developers/reference" className="font-medium text-primary underline">API reference</Link>, or
          set up <Link href="/developers/webhooks" className="font-medium text-primary underline">webhooks</Link> to hear about new messages.
        </p>
      </DocSection>

      <DocSection id="authentication" title="API keys">
        <p className="leading-7">
          Send the key as a bearer token on every request. Each key belongs to one workspace and only ever sees
          that workspace’s data.
        </p>
        <CodeBlock label="Header" code={`Authorization: Bearer ${EXAMPLE_KEY}`} />
        <ul className="list-disc space-y-1.5 pl-6 leading-7">
          <li>Keep keys on your server. Never put them in a website, an app or a public code repository.</li>
          <li>Revoke a key in <strong>Settings → API keys</strong>; it stops working on its next request.</li>
          <li>
            If your workspace owner limits {BRAND.name} to certain IP addresses and applies that to API keys, calls
            from other addresses get <InlineCode>403 forbidden</InlineCode>.
          </li>
          <li>All keys start with <InlineCode>{API_KEY_PREFIX}</InlineCode>. That prefix lets secret scanners spot a leaked key.</li>
        </ul>
      </DocSection>

      <DocSection id="scopes" title="Scopes">
        <p className="leading-7">
          A key can do only what its scopes allow, whoever created it. Give each integration the fewest it needs.
          A key with no scopes can still call <InlineCode>GET /me</InlineCode>.
        </p>
        <DocTable
          head={["Scope", "Allows"]}
          rows={SCOPES.map((s) => [<InlineCode key="s">{s.scope}</InlineCode>, s.description])}
        />
      </DocSection>

      <DocSection id="errors" title="Responses and errors">
        <p className="leading-7">
          Successful calls answer <InlineCode>{"{ \"data\": … }"}</InlineCode>. Failed calls answer with an error
          object. Check <InlineCode>error.code</InlineCode> in your code; it never changes.{" "}
          <InlineCode>error.message</InlineCode> is written for people and may be reworded.
        </p>
        <CodeBlock
          label="Error response"
          code={JSON.stringify({ error: { code: "forbidden", message: "This API key is missing the 'messages:send' scope" } }, null, 2)}
        />
        <DocTable
          head={["Status", "Code", "Meaning"]}
          rows={COMMON_ERRORS.map((e) => [String(e.status), <InlineCode key="c">{e.code}</InlineCode>, e.when])}
        />
      </DocSection>

      <DocSection id="rate-limits" title="Rate limits">
        <p className="leading-7">
          Each key can make {RATE_LIMIT_PER_MINUTE} requests a minute. Over that, calls answer{" "}
          <InlineCode>429 rate_limited</InlineCode> with these headers:
        </p>
        <DocTable
          head={["Header", "Meaning"]}
          rows={[
            [<InlineCode key="a">Retry-After</InlineCode>, "Seconds to wait before trying again."],
            [<InlineCode key="b">X-RateLimit-Limit</InlineCode>, "Requests allowed per minute."],
            [<InlineCode key="c">X-RateLimit-Remaining</InlineCode>, "Requests left in this minute."],
            [<InlineCode key="d">X-RateLimit-Reset</InlineCode>, "When the minute resets."],
          ]}
        />
        <p className="leading-7">
          Sending to many people? Use one <Link href="/developers/reference#broadcasts" className="font-medium text-primary underline">broadcast</Link>{" "}
          call for up to 1,000 numbers instead of one call per message.
        </p>
      </DocSection>

      <DocSection id="pagination" title="Pagination">
        <p className="leading-7">
          Lists return {PAGE_SIZE_DEFAULT} items by default; ask for up to {PAGE_SIZE_MAX} with{" "}
          <InlineCode>limit</InlineCode>. To get the next page, pass <InlineCode>meta.next_cursor</InlineCode> back as{" "}
          <InlineCode>cursor</InlineCode>. When it is <InlineCode>null</InlineCode>, you have the last page. Treat the
          cursor as an opaque value and don’t build your own.
        </p>
        <CodeBlock
          label="Two pages"
          code={[
            "GET /api/v1/contacts?limit=50",
            '→ { "data": [ … ], "meta": { "next_cursor": "eyJjIjoiMjAyNi0xMi0yMCJ9" } }',
            "",
            "GET /api/v1/contacts?limit=50&cursor=eyJjIjoiMjAyNi0xMi0yMCJ9",
            '→ { "data": [ … ], "meta": { "next_cursor": null } }',
          ].join("\n")}
        />
      </DocSection>

      <DocSection id="downloads" title="OpenAPI and Postman">
        <p className="leading-7">
          Load the whole API into your tools. Both files are made from the same source as these pages, so they
          always match.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href="/developers/openapi.json"
            download="metawox-openapi.json"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Download OpenAPI 3.1 file
          </a>
          <a
            href="/developers/postman.json"
            download="metawox-postman-collection.json"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Download Postman collection
          </a>
        </div>
        <p className="leading-7 text-muted-foreground">
          In Postman, import the collection and set the <InlineCode>apiKey</InlineCode> variable to your key.
        </p>
      </DocSection>

      <DocSection id="mcp" title="AI assistants (MCP)">
        <p className="leading-7">
          AI assistants that support the Model Context Protocol, such as Claude Desktop, Claude Code and Cursor,
          can work with your {BRAND.name} data through the open-source <InlineCode>wacrm-mcp</InlineCode> server, using
          one of your API keys. Add this to the assistant’s MCP settings:
        </p>
        <CodeBlock
          label="MCP settings"
          code={JSON.stringify(
            {
              mcpServers: {
                metawox: {
                  command: "npx",
                  args: ["-y", "wacrm-mcp"],
                  env: { WACRM_BASE_URL: SITE_URL, WACRM_API_KEY: EXAMPLE_KEY },
                },
              },
            },
            null,
            2
          )}
        />
        <p className="leading-7">
          It can only read until you add <InlineCode>{'"WACRM_ENABLE_WRITES": "true"'}</InlineCode> to{" "}
          <InlineCode>env</InlineCode>; broadcasts need <InlineCode>{'"WACRM_ENABLE_BROADCASTS": "true"'}</InlineCode> as
          well. For an assistant that only looks things up, give it a key with just the read scopes.
        </p>
      </DocSection>
    </div>
  );
}
