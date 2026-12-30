import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock, CodeTabs } from "@/components/developers/code";
import { DocSection, DocTable, InlineCode } from "@/components/developers/parts";
import { SITE_URL } from "@/content/marketing";
import { ENDPOINTS, EVENTS, eventEnvelope } from "@/lib/developers/spec";
import { SIGNATURE_SNIPPETS, SNIPPET_LANGUAGES, buildSnippet, type SnippetLanguage } from "@/lib/developers/snippets";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Webhooks: ${BRAND.name} WhatsApp API`,
  description:
    `Get ${BRAND.name} events as they happen: new WhatsApp messages, delivery status and new conversations, signed with HMAC-SHA256. Signature check code for Node.js, Python and PHP.`,
  alternates: { canonical: `${SITE_URL}/developers/webhooks` },
};

const createWebhook = ENDPOINTS.find((e) => e.id === "create-webhook")!;
const createSnippets = Object.fromEntries(
  SNIPPET_LANGUAGES.map((l) => [l.id, buildSnippet(l.id, createWebhook, SITE_URL)])
) as Record<SnippetLanguage, string>;

export default function WebhooksPage() {
  return (
    <div className="space-y-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Webhooks</h1>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Instead of asking {BRAND.name} for changes, give it an address and it will POST to you when a customer
          writes, when a message is delivered or read, and when a new conversation starts.
        </p>
      </header>

      <DocSection id="setup" title="Add an endpoint">
        <p className="leading-7">
          Use a key with the <InlineCode>webhooks:manage</InlineCode> scope. The answer contains a{" "}
          <InlineCode>secret</InlineCode> starting with <InlineCode>whsec_</InlineCode>, shown only this once. Store it
          with your other secrets; you need it to check signatures.
        </p>
        <CodeTabs title="Add a webhook" snippets={createSnippets} />
        <p className="leading-7">
          List, change, pause or delete endpoints with the{" "}
          <Link href="/developers/reference#webhooks" className="font-medium text-primary underline">webhook calls</Link>.
        </p>
      </DocSection>

      <DocSection id="events" title="Events">
        <DocTable
          head={["Event", "Sent when"]}
          rows={EVENTS.map((e) => [<InlineCode key="e">{e.event}</InlineCode>, e.description])}
        />
        <p className="leading-7 text-muted-foreground">
          Webhooks from automation steps and the Integrations page are set up in the app and work separately from
          these.
        </p>
      </DocSection>

      <DocSection id="payload" title="What you receive">
        <p className="leading-7">
          Every delivery is a JSON POST with the same outer shape. <InlineCode>id</InlineCode> is unique per
          delivery, so you can ignore repeats; <InlineCode>data</InlineCode> depends on the event.
        </p>
        {EVENTS.map((e) => (
          <CodeBlock key={e.event} label={e.event} code={JSON.stringify(eventEnvelope(e.event), null, 2)} />
        ))}
        <DocTable
          head={["Header", "Value"]}
          rows={[
            [<InlineCode key="a">X-Wacrm-Event</InlineCode>, "The event name, the same as event in the body."],
            [<InlineCode key="b">X-Wacrm-Webhook-Id</InlineCode>, "Which of your endpoints this delivery is for."],
            [<InlineCode key="c">X-Wacrm-Signature</InlineCode>, "t=<unix seconds>,v1=<signature>. See below."],
          ]}
        />
      </DocSection>

      <DocSection id="signatures" title="Check the signature">
        <p className="leading-7">
          Anyone can POST to a public address, so check every delivery before acting on it.{" "}
          <InlineCode>v1</InlineCode> is the HMAC-SHA256 of <InlineCode>{"<t>.<raw body>"}</InlineCode> made with your
          secret, in hex.
        </p>
        <ol className="list-decimal space-y-1.5 pl-6 leading-7">
          <li>Read the body exactly as it arrived, before parsing JSON. Parsing and re-encoding changes the bytes.</li>
          <li>Work out the signature yourself and compare in constant time.</li>
          <li>Reject deliveries whose <InlineCode>t</InlineCode> is more than five minutes from now, so an old one can’t be replayed.</li>
        </ol>
        <CodeTabs title="Check a signature" snippets={SIGNATURE_SNIPPETS} />
      </DocSection>

      <DocSection id="delivery" title="Delivery rules">
        <ul className="list-disc space-y-1.5 pl-6 leading-7">
          <li>Answer with any 2xx status within a few seconds. Do slow work after you’ve answered.</li>
          <li>Each event is sent once. Redirects aren’t followed. A failed delivery isn’t retried yet.</li>
          <li>
            Status updates can arrive twice or out of order, because WhatsApp sends them that way. Ignore repeat{" "}
            <InlineCode>id</InlineCode>s and don’t rely on the order.
          </li>
          <li>
            After many failures in a row the endpoint is paused (<InlineCode>is_active: false</InlineCode>). Fix your
            server, then turn it back on with Update a webhook.
          </li>
          <li>Status updates cover inbox and API messages, not broadcast-only sends.</li>
          <li>
            The address must be https and on the public internet. Local and private network addresses are refused.
          </li>
          <li>When something matters, check the API too, for example by listing a conversation’s messages.</li>
        </ul>
      </DocSection>
    </div>
  );
}
