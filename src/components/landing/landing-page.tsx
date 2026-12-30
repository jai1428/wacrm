import Link from "next/link";
import {
  Inbox,
  Megaphone,
  FileCheck2,
  Workflow,
  GitBranch,
  Bot,
  KanbanSquare,
  Contact,
  BarChart3,
  Users,
  Check,
  CheckCheck,
  ShieldCheck,
  Lock,
  Languages,
  Code2,
  Webhook,
  Sparkles,
  FileSpreadsheet,
  BookOpen,
  KeyRound,
  Hand,
} from "lucide-react";
import { PUBLIC_PLANS, SHOW_PRICES } from "@/lib/plans";
import { UseCaseTabs } from "@/components/landing/use-case-tabs";

import { DEMO_URL, GENERAL_FAQS, SITE_URL } from "@/content/marketing";
import {
  CtaBand,
  DemoButton,
  FaqList,
  JsonLd,
  SectionHeading,
  TrialButton,
  faqSchema,
  focusRing,
} from "@/components/marketing/blocks";
import { BRAND } from "@/lib/brand";

/* ------------------------------------------------------------------ */
/* Hero product mock: a shared inbox, built in markup (no screenshot) */
/* ------------------------------------------------------------------ */

function InboxMock() {
  const chats = [
    { name: "Priya Sharma", line: "Is the 1 kg chocolate cake…", time: "10:42", unread: true, active: true },
    { name: "Arjun Mehta", line: "Sent the GST invoice, thanks", time: "10:15" },
    { name: "Sunita Rao", line: "What time do you open on Sunday?", time: "09:58" },
  ];
  return (
    <div
      aria-hidden="true"
      className="relative overflow-hidden rounded-2xl border border-border bg-background shadow-[0_24px_60px_-20px_rgba(10,95,214,0.35)]"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="ml-3 text-xs text-muted-foreground">Inbox, 3 open chats</span>
      </div>
      <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[190px_1fr]">
        <ul className="border-r border-border">
          {chats.map((c) => (
            <li key={c.name} className={`border-b border-border px-3 py-3 ${c.active ? "bg-primary/[0.07]" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-semibold">{c.name}</span>
                <span className="text-[11px] text-muted-foreground">{c.time}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate text-xs text-muted-foreground">{c.line}</span>
                {c.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-brand-green" />}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex min-h-[300px] flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <div>
              <div className="text-[13px] font-semibold">Priya Sharma</div>
              <div className="text-[11px] text-muted-foreground">Assigned to Ravi</div>
            </div>
            <span className="whitespace-nowrap rounded-full bg-brand-green/15 px-2 py-0.5 text-[11px] font-medium text-brand-green">
              New order
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-2.5 bg-primary/[0.03] px-4 py-4 text-[13px]">
            <p className="max-w-[80%] self-start rounded-2xl rounded-tl-sm bg-background px-3 py-2 shadow-sm ring-1 ring-border">
              Hi! Is the 1 kg chocolate cake available for Saturday?
            </p>
            <p className="max-w-[80%] self-end rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
              Yes, it is. Shall I book it for 4 pm pickup?
              <span className="ml-2 inline-flex translate-y-0.5 items-center opacity-90">
                <CheckCheck className="h-3.5 w-3.5" />
              </span>
            </p>
            <p className="max-w-[80%] self-start rounded-2xl rounded-tl-sm bg-background px-3 py-2 shadow-sm ring-1 ring-border">
              Perfect, please write &quot;Happy birthday Aai&quot; on it.
            </p>
            <div className="mt-auto rounded-lg border border-dashed border-primary/40 bg-background px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">AI draft:</span> Noted! Cake booked for Saturday, 4 pm,
              with &quot;Happy birthday Aai&quot;. Total ₹850.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* AI section mock: knowledge base + handoff */
function AiMock() {
  return (
    <div aria-hidden="true" className="rounded-2xl border border-border bg-background p-5 shadow-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BookOpen className="h-3.5 w-3.5" /> Knowledge base: price list, timings, return policy
      </div>
      <div className="mt-4 space-y-2.5 text-[13px]">
        <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2">Do you deliver to Pune? How long does it take?</p>
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
          Yes, we deliver across Pune in 2 to 3 working days, free above ₹999.
          <div className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
            <Sparkles className="h-3 w-3" /> Answered by AI from your return policy
          </div>
        </div>
        <p className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2">I want to change my order address.</p>
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          <Hand className="h-3.5 w-3.5 text-primary" /> Handed over to Ravi, the AI stays quiet in this chat
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------- */
/* Content                                        */
/* ---------------------------------------------- */

const PROOF = [
  { icon: ShieldCheck, text: "Official WhatsApp Business Platform" },
  { icon: Lock, text: "Each business's data kept separate" },
  { icon: KeyRound, text: "Access tokens stored encrypted" },
  { icon: Languages, text: "English, Español, Português, 한국어" },
];

const PROBLEMS = [
  {
    before: "Chats are spread across three staff phones.",
    after: "Everyone works from one shared inbox on the official WhatsApp API.",
  },
  {
    before: "Leads go cold because nobody followed up.",
    after: "Automations and a pipeline make sure every enquiry gets a next step.",
  },
  {
    before: "Festival offers are forwarded one contact at a time.",
    after: "One broadcast reaches thousands, with delivery and read reports.",
  },
];

const FEATURES = [
  { icon: Inbox, title: "WhatsApp shared inbox", href: "/features/shared-inbox", body: "Every chat in one place. Assign chats, add internal notes and set a status, from any device." },
  { icon: Megaphone, title: "WhatsApp broadcasts", href: "/features/broadcasts", body: "Send offers and updates to the right contacts, with delivery and read tracking for each person." },
  { icon: FileCheck2, title: "Message templates", href: "/features/broadcasts", body: "Create templates, submit them to Meta for approval and use them in broadcasts and chats." },
  { icon: Workflow, title: "WhatsApp automation", href: "/features/automations", body: "Trigger actions on new messages, keywords, new contacts or a schedule, with waits and conditions." },
  { icon: GitBranch, title: "Chat flows", href: "/features/automations", body: "Build step-by-step conversations that collect details and route customers, without code." },
  { icon: Bot, title: "AI agent", href: "/features/ai-agent", body: "Draft replies in one click or let the AI answer from your own knowledge base." },
  { icon: KanbanSquare, title: "Sales pipelines", href: "/features/sales-crm", body: "Track every enquiry from new lead to paid, with the chat attached to the deal." },
  { icon: Contact, title: "Contacts and segments", href: "/features/sales-crm", body: "Tags, custom fields, notes and CSV import keep customer details tidy and searchable." },
  { icon: BarChart3, title: "Live dashboard", href: "/features/sales-crm", body: "Response times, daily chat volume, pipeline value and team activity at a glance." },
  { icon: Users, title: "Team roles", href: "/features/shared-inbox", body: "Owners, admins, agents and viewers each see what they need. Invite teammates with a link." },
];

const AI_POINTS = [
  { title: "One-click drafts", body: "The AI suggests a reply in the inbox. Your teammate edits it or sends it as it is." },
  { title: "Answers from your knowledge base", body: "Add FAQs, policies and price lists. The AI replies from your content, not from guesswork." },
  { title: "Clean human handoff", body: "Set a cap per conversation. When a customer needs a person, the AI steps back." },
  { title: "Pay by tokens, or bring your key", body: "Pay only for the tokens each reply uses, from a separate AI wallet. Or connect your own OpenAI or Anthropic key." },
];

const TOOLS = [
  { icon: Code2, title: "Public REST API", body: "Read and update contacts, conversations and deals with scoped, revocable API keys." },
  { icon: Webhook, title: "Webhooks", body: "Send events to your own systems when messages arrive or deals move." },
  { icon: Sparkles, title: "MCP server", body: "Let AI assistants such as Claude work with your CRM, read-only unless you allow writes." },
  { icon: FileSpreadsheet, title: "CSV import", body: "Bring in contacts from spreadsheets or another tool, with duplicates removed." },
];

const STEPS = [
  { title: "Create your account", body: "Sign up with your email. Your 14-day trial starts straight away." },
  { title: "Connect your WhatsApp number", body: "Link your WhatsApp Business number through Meta's official connection. We help you through it." },
  { title: "Start replying as a team", body: "Invite your staff, import contacts and send your first broadcast the same day." },
];

/* ---------------------------------------------- */
/* Structured data (schema.org) for search and AI */
/* ---------------------------------------------- */

const HOME_SCHEMA = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: BRAND.name,
    url: SITE_URL,
    logo: `${SITE_URL}${BRAND.logo.icon512}`,
    parentOrganization: { "@type": "Organization", name: BRAND.company },
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "sales",
      url: DEMO_URL,
      availableLanguage: ["English", "Hindi"],
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: BRAND.name,
    url: SITE_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
    inLanguage: "en-IN",
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: BRAND.name,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "WhatsApp CRM",
    operatingSystem: "Web browser",
    url: SITE_URL,
    description:
      `${BRAND.name} is a WhatsApp CRM and shared team inbox with broadcasts, automations, chat flows, an AI agent and sales pipelines, built on the official WhatsApp Business Platform.`,
    featureList: FEATURES.map((f) => f.title),
    publisher: { "@id": `${SITE_URL}/#organization` },
  },
  faqSchema(GENERAL_FAQS),
];

/* ---------------------------------------------- */
/* Page                                           */
/* ---------------------------------------------- */

export function LandingPage() {
  return (
    <>
      <JsonLd data={HOME_SCHEMA} />

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[linear-gradient(180deg,rgba(10,95,214,0.08),transparent)]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
          <div>
            <h1 className="text-[2.4rem] font-extrabold leading-[1.06] tracking-[-0.03em] sm:text-[3.4rem]">
              WhatsApp CRM and shared team inbox for growing businesses
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
              {BRAND.name} gives your whole team one WhatsApp Business number to work from, with broadcasts,
              automations, an AI agent and sales pipelines, built on the official WhatsApp Business Platform.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <TrialButton />
              <DemoButton />
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              14-day free trial. No card needed. Message costs shown before you send.
            </p>
          </div>
          <InboxMock />
        </div>
      </section>

      {/* Proof strip */}
      <section aria-label={`Why businesses trust ${BRAND.name}`} className="border-y border-border">
        <ul className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-5 py-6 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {PROOF.map((p) => (
            <li key={p.text} className="flex items-center gap-3">
              <p.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="font-medium">{p.text}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Before and after */}
      <section className="bg-primary/[0.035] py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            title="Why move your business to the WhatsApp Business API?"
            lead={`Most businesses outgrow a single phone long before they notice. Here is what changes with ${BRAND.name}.`}
          />
          <div className="mt-10 divide-y divide-border rounded-2xl border border-border bg-background">
            {PROBLEMS.map((p) => (
              <div key={p.before} className="grid gap-2 px-6 py-5 md:grid-cols-2 md:gap-10">
                <p className="text-muted-foreground line-through decoration-muted-foreground/40">{p.before}</p>
                <p className="font-medium">{p.after}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Feature grid */}
      <section id="features" className="scroll-mt-20 py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            title="WhatsApp CRM features for sales and support teams"
            lead="One product instead of a phone, a spreadsheet and a bulk-messaging tool."
          />
          <ul className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <f.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="font-semibold">
                  <Link href={f.href} className={`hover:text-primary ${focusRing}`}>
                    {f.title}
                  </Link>
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{f.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* AI agent */}
      <section id="ai" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-2">
          <div>
            <SectionHeading
              title="AI chatbot for WhatsApp that knows your business"
              lead="Answer common questions instantly, day and night, and bring in a person when it matters."
            />
            <ul className="mt-8 grid gap-6 sm:grid-cols-2">
              {AI_POINTS.map((p) => (
                <li key={p.title}>
                  <h3 className="font-semibold">{p.title}</h3>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{p.body}</p>
                </li>
              ))}
            </ul>
            <Link
              href="/features/ai-agent"
              className={`mt-8 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline ${focusRing}`}
            >
              Learn about the AI agent
            </Link>
          </div>
          <AiMock />
        </div>
      </section>

      {/* Use cases */}
      <section id="use-cases" className="scroll-mt-20 py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            title="WhatsApp CRM for every kind of business"
            lead={`Pick your kind of business to see how teams use ${BRAND.name} day to day.`}
          />
          <UseCaseTabs />
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 border-t border-border py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading title="How to get started with the WhatsApp Business API" lead="Up and running in an afternoon." />
          <ol className="mt-12 grid gap-8 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t-2 border-primary pt-5">
                <span className="text-sm font-semibold text-primary">Step {i + 1}</span>
                <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 leading-7 text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Integrations */}
      <section id="tools" className="scroll-mt-20 border-t border-border py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            title="WhatsApp API integrations for your existing tools"
            lead="Open by design, so your developer or your AI assistant can build on top of your CRM."
          />
          <ul className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-border ring-1 ring-border sm:grid-cols-2 lg:grid-cols-4">
            {TOOLS.map((t) => (
              <li key={t.title} className="bg-background p-6">
                <t.icon className="h-6 w-6 text-primary" aria-hidden="true" />
                <h3 className="mt-4 font-semibold">{t.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{t.body}</p>
              </li>
            ))}
          </ul>
          <Link
            href="/integrations"
            className={`mt-8 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline ${focusRing}`}
          >
            See all integrations
          </Link>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-20">
        <div className="mx-auto max-w-6xl px-5">
          <SectionHeading
            title="WhatsApp CRM pricing and plans"
            lead={
              SHOW_PRICES
                ? "Prices are per month, before 18% GST."
                : "Launch pricing is coming soon. Start a free trial today and we will share prices before your trial ends."
            }
          />
          <PlanCards />
          <p className="mt-6 text-sm">
            <Link href="/pricing" className={`font-semibold text-primary underline-offset-4 hover:underline ${focusRing}`}>
              Compare plans and WhatsApp API charges
            </Link>
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <SectionHeading title="WhatsApp CRM FAQs" lead="Something else on your mind? A person will reply." />
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
                Message us on WhatsApp
              </a>
              <Link href="/faq" className="font-semibold text-primary hover:underline">
                All questions
              </Link>
            </div>
          </div>
          <FaqList faqs={GENERAL_FAQS} />
        </div>
      </section>

      <CtaBand />
    </>
  );
}

/** Plan cards, shared by the home page and /pricing. */
export function PlanCards() {
  return (
    <>
      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        {PUBLIC_PLANS.map((plan) => (
          <div
            key={plan.id}
            className={`flex flex-col rounded-2xl bg-background p-7 ${plan.highlighted ? "ring-2 ring-primary" : "ring-1 ring-border"}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold">{plan.name}</h3>
              {plan.highlighted && (
                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">Recommended</span>
              )}
            </div>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{plan.forWho}</p>
            <p className="mt-5 text-3xl font-extrabold tracking-tight">
              {SHOW_PRICES && plan.monthlyInr !== null ? (
                <>
                  ₹{plan.monthlyInr.toLocaleString("en-IN")}
                  <span className="text-base font-medium text-muted-foreground"> a month</span>
                </>
              ) : (
                <span className="text-lg font-semibold text-muted-foreground">Price at launch</span>
              )}
            </p>
            <ul className="mt-6 flex-1 space-y-3 text-sm">
              {plan.features.map((feat) => (
                <li key={feat} className="flex gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" aria-hidden="true" />
                  {feat}
                </li>
              ))}
            </ul>
            <Link
              href="/signup"
              className={`mt-8 inline-flex h-11 items-center justify-center rounded-lg text-sm font-semibold ${focusRing} ${
                plan.highlighted
                  ? "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]"
                  : "border border-border hover:bg-muted"
              }`}
            >
              Start free trial
            </Link>
          </div>
        ))}
      </div>
      <div className="mt-8 rounded-2xl border border-border bg-background px-6 py-5 text-sm leading-6">
        <span className="font-semibold">Your cost = your {BRAND.name} plan + message charges + AI, if you use it.</span>{" "}
        <span className="text-muted-foreground">
          Meta bills template messages to your own WhatsApp Business account, and {BRAND.name} adds a platform fee of 10% of
          Meta&apos;s rate from your message wallet. {BRAND.name} AI is paid by tokens from a separate AI wallet.
          Need more than Pro?{" "}
          <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
            Talk to us on WhatsApp
          </a>
          .
        </span>
      </div>
    </>
  );
}
