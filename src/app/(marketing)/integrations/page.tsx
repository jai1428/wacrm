import Link from "next/link";
import { MessageCircle, Bot, Code2, Webhook, Sparkles, FileSpreadsheet, KeyRound, BrainCircuit, type LucideIcon } from "lucide-react";
import { pageMetadata } from "@/components/marketing/feature-page";
import { Breadcrumbs, CtaBand, FaqList, JsonLd, breadcrumbSchema, faqSchema } from "@/components/marketing/blocks";
import type { Faq } from "@/content/marketing";
import { BRAND } from "@/lib/brand";

export const metadata = pageMetadata({
  title: "WhatsApp CRM Integrations: API, Webhooks, AI and MCP",
  description:
    `Connect ${BRAND.name} to the official WhatsApp Business Platform, OpenAI and Anthropic, your own systems through the REST API and webhooks, and AI assistants through the MCP server.`,
  path: "/integrations",
});

const CRUMBS = [
  { name: "Home", href: "/" },
  { name: "Integrations", href: "/integrations" },
];

type Integration = { icon: LucideIcon; name: string; body: string; href?: string };
const GROUPS: { id: string; heading: string; intro: string; items: Integration[] }[] = [
  {
    id: "whatsapp",
    heading: "WhatsApp Business Platform",
    intro: `${BRAND.name} connects to Meta's official WhatsApp Business Platform (Cloud API), so your number stays safe and messages are delivered reliably.`,
    items: [
      { icon: MessageCircle, name: "WhatsApp Cloud API", body: "Send and receive messages, media and templates on your own WhatsApp Business number.", href: "/features/shared-inbox" },
      { icon: KeyRound, name: "Message templates", body: "Create templates, submit them to Meta and sync their approval status.", href: "/features/broadcasts" },
    ],
  },
  {
    id: "ai",
    heading: "AI providers",
    intro: `Pay by tokens from your ${BRAND.name} AI wallet, or bring your own key for AI replies, drafts and knowledge base search.`,
    items: [
      { icon: Bot, name: "OpenAI", body: "Use OpenAI models for the AI agent and reply drafts, and OpenAI embeddings for knowledge base search.", href: "/features/ai-agent" },
      { icon: BrainCircuit, name: "Anthropic", body: "Use Anthropic's Claude models for the AI agent and reply drafts.", href: "/features/ai-agent" },
    ],
  },
  {
    id: "developers",
    heading: "Developer integrations",
    intro: `Connect ${BRAND.name} to your ERP, billing, website or internal tools.`,
    items: [
      { icon: Code2, name: "REST API", body: "Send messages, manage contacts and conversations and run broadcasts with scoped, revocable API keys.", href: "/developers" },
      { icon: Webhook, name: "Webhooks", body: "Get signed events when a customer writes or a message is delivered, or call your own URL from an automation step.", href: "/developers/webhooks" },
      { icon: Sparkles, name: "MCP server", body: "Let AI assistants that support the Model Context Protocol, such as Claude, work with your CRM.", href: "/developers#mcp" },
    ],
  },
  {
    id: "data",
    heading: "Data import",
    intro: `Move your existing customers into ${BRAND.name} in minutes.`,
    items: [
      { icon: FileSpreadsheet, name: "CSV import", body: "Import contacts from a spreadsheet or another tool, with duplicates removed.", href: "/features/sales-crm" },
    ],
  },
];

const FAQS: Faq[] = [
  {
    q: `Does ${BRAND.name} integrate with Shopify or other ecommerce platforms?`,
    a: `Not with a built-in app yet. Developers can connect any platform through the ${BRAND.name} REST API and webhooks.`,
  },
  {
    q: `Can I connect ${BRAND.name} to Google Sheets or Zapier?`,
    a: "There is no native connector today. You can export or import contacts as CSV, or connect tools through the REST API and webhooks.",
  },
  {
    q: "Do I need my own AI subscription?",
    a: `No. You can use ${BRAND.name} AI and pay by tokens from your AI wallet (1 credit = 1,000 tokens). If you prefer, connect your own OpenAI or Anthropic key and pay the provider directly.`,
  },
];

export default function IntegrationsPage() {
  return (
    <>
      <JsonLd data={[breadcrumbSchema(CRUMBS), faqSchema(FAQS)]} />
      <section className="border-b border-border bg-primary/[0.035]">
        <div className="mx-auto max-w-6xl px-5 pb-14 pt-10 lg:pt-14">
          <Breadcrumbs items={CRUMBS} />
          <h1 className="mt-6 max-w-3xl text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
            WhatsApp CRM integrations
          </h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-muted-foreground">
            {BRAND.name} works with the official WhatsApp Business Platform, OpenAI and Anthropic for AI, and your own
            systems through a REST API, webhooks and an MCP server. Here is everything {BRAND.name} connects to today.
          </p>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} id={g.id} className="scroll-mt-20 border-b border-border py-14">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">{g.heading}</h2>
              <p className="mt-2 leading-7 text-muted-foreground">{g.intro}</p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {g.items.map((it) => (
                <li key={it.name} className="rounded-xl p-5 ring-1 ring-border">
                  <it.icon className="h-6 w-6 text-primary" aria-hidden="true" />
                  <h3 className="mt-3 font-semibold">{it.name}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{it.body}</p>
                  {it.href && (
                    <Link href={it.href} className="mt-3 inline-flex text-sm font-semibold text-primary hover:underline">
                      Learn more<span className="sr-only"> about {it.name}</span>
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      <section className="py-14">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
          <h2 className="text-2xl font-bold tracking-tight">Integration questions</h2>
          <FaqList faqs={FAQS} />
        </div>
      </section>
      <CtaBand />
    </>
  );
}
