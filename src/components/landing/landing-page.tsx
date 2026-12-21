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
import { BrandLockup } from "@/components/layout/brand-logo";
import { PUBLIC_PLANS, SHOW_PRICES } from "@/lib/plans";
import { UseCaseTabs } from "@/components/landing/use-case-tabs";

const CONTACT_EMAIL = "likejai@gmail.com";
const DEMO_WHATSAPP = "918368140344";
const DEMO_URL = `https://wa.me/${DEMO_WHATSAPP}?text=${encodeURIComponent(
  "Hi, I'd like a demo of Metawox.",
)}`;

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
  { icon: Inbox, title: "Shared team inbox", body: "Every chat in one place. Assign chats, add internal notes and set a status, from any device." },
  { icon: Megaphone, title: "Broadcasts", body: "Send offers and updates to the right contacts, with delivery and read tracking for each person." },
  { icon: FileCheck2, title: "Message templates", body: "Create templates, submit them to Meta for approval and use them in broadcasts and chats." },
  { icon: Workflow, title: "Automations", body: "Trigger actions on new messages, keywords, new contacts or a schedule, with waits and conditions." },
  { icon: GitBranch, title: "Chat flows", body: "Build step-by-step conversations that collect details and route customers, without code." },
  { icon: Bot, title: "AI agent", body: "Draft replies in one click or let the AI answer from your own knowledge base." },
  { icon: KanbanSquare, title: "Pipelines and deals", body: "Track every enquiry from new lead to paid, with the chat attached to the deal." },
  { icon: Contact, title: "Contacts and segments", body: "Tags, custom fields, notes and CSV import keep customer details tidy and searchable." },
  { icon: BarChart3, title: "Live dashboard", body: "Response times, daily chat volume, pipeline value and team activity at a glance." },
  { icon: Users, title: "Team roles", body: "Owners, admins, agents and viewers each see what they need. Invite teammates with a link." },
];

const AI_POINTS = [
  { title: "One-click drafts", body: "The AI suggests a reply in the inbox. Your teammate edits it or sends it as it is." },
  { title: "Answers from your knowledge base", body: "Add FAQs, policies and price lists. The AI replies from your content, not from guesswork." },
  { title: "Clean human handoff", body: "Set a cap per conversation. When a customer needs a person, the AI steps back." },
  { title: "Your own AI key", body: "Connect your OpenAI or Anthropic key. Your data stays yours and there is no per-seat AI fee." },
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

const FAQS = [
  {
    q: "Do I need the WhatsApp Business API?",
    a: "Yes. Metawox runs on Meta's official WhatsApp Business Platform, so your number is not at risk the way it is with unofficial tools. We guide you through connecting it.",
  },
  {
    q: "Who pays for WhatsApp messages?",
    a: "Meta charges per template message and bills your own WhatsApp Business account directly. Metawox adds no markup. Replies inside a customer's 24-hour window are free within Meta's limits.",
  },
  {
    q: "Can I keep my current WhatsApp number?",
    a: "Yes, if it can be moved to the WhatsApp Business API. A number used on the WhatsApp app has to be moved over, and we explain what that means before you switch.",
  },
  {
    q: "Do I need technical skills?",
    a: "No. Automations, flows and broadcasts are set up with forms and a visual builder. The API and webhooks are there if your developer wants them.",
  },
  {
    q: "Which AI does the AI agent use?",
    a: "You connect your own OpenAI or Anthropic key. Your key is stored encrypted and you pay the AI provider directly for what you use.",
  },
  {
    q: "Is my customers' data safe?",
    a: "Each business's data is kept separate at the database level, traffic is encrypted, and access tokens are stored encrypted. Read our privacy policy for details.",
  },
  {
    q: "Can I see a demo first?",
    a: "Yes. Message us on WhatsApp and we will show you Metawox with your own use case.",
  },
  {
    q: "Can I cancel any time?",
    a: "Yes. There is no lock-in: cancel whenever you like and keep access until the end of the period you paid for.",
  },
];

/* ---------------------------------------------- */
/* Small building blocks                          */
/* ---------------------------------------------- */

function SectionHeading({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="max-w-2xl">
      <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
      {lead && <p className="mt-3 text-lg leading-8 text-muted-foreground">{lead}</p>}
    </div>
  );
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function TrialButton({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/signup"
      className={`inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-[var(--primary-hover)] ${focusRing} ${className}`}
    >
      Start free trial
    </Link>
  );
}

function DemoButton({ className = "" }: { className?: string }) {
  return (
    <a
      href={DEMO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex h-11 items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-muted ${focusRing} ${className}`}
    >
      Book a demo
    </a>
  );
}

/* ---------------------------------------------- */
/* Page                                           */
/* ---------------------------------------------- */

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* 1. Header */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Link href="/" aria-label="Metawox home">
            <BrandLockup size={32} />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-6 text-sm text-muted-foreground lg:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#ai" className="hover:text-foreground">AI agent</a>
            <a href="#use-cases" className="hover:text-foreground">Use cases</a>
            <a href="#plans" className="hover:text-foreground">Plans</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Log in
            </Link>
            <a
              href={DEMO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`hidden h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted md:inline-flex ${focusRing}`}
            >
              Book a demo
            </a>
            <TrialButton className="h-10" />
          </div>
        </div>
      </header>

      <main id="main">
        {/* 2. Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[linear-gradient(180deg,rgba(10,95,214,0.08),transparent)]"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
            <div>
              <h1 className="text-[2.6rem] font-extrabold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
                Run your business on WhatsApp, together.
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
                Metawox gives your team one shared WhatsApp inbox, broadcasts, automations and an AI agent, built on
                the official WhatsApp Business Platform for growing Indian businesses.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <TrialButton />
                <DemoButton />
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                14-day free trial. No card needed. No markup on Meta&apos;s message charges.
              </p>
            </div>
            <InboxMock />
          </div>
        </section>

        {/* 3. Proof strip */}
        <section aria-label="Why businesses trust Metawox" className="border-y border-border">
          <ul className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-5 py-6 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {PROOF.map((p) => (
              <li key={p.text} className="flex items-center gap-3">
                <p.icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="font-medium">{p.text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* 4. Before and after */}
        <section className="bg-primary/[0.035] py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="WhatsApp is where your customers are. Your team should be there too."
              lead="Most businesses outgrow a single phone long before they notice. Here is what changes with Metawox."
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

        {/* 5. Feature grid */}
        <section id="features" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Everything your team needs to sell and support on WhatsApp"
              lead="One product instead of a phone, a spreadsheet and a bulk-messaging tool."
            />
            <dl className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
              {FEATURES.map((f) => (
                <div key={f.title}>
                  <dt className="font-semibold">
                    <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <f.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    {f.title}
                  </dt>
                  <dd className="mt-2 text-sm leading-6 text-muted-foreground">{f.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 6. AI agent */}
        <section id="ai" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-2">
            <div>
              <SectionHeading
                title="An AI agent that knows your business"
                lead="Answer common questions instantly, day and night, and bring in a person when it matters."
              />
              <dl className="mt-8 grid gap-6 sm:grid-cols-2">
                {AI_POINTS.map((p) => (
                  <div key={p.title}>
                    <dt className="font-semibold">{p.title}</dt>
                    <dd className="mt-1.5 text-sm leading-6 text-muted-foreground">{p.body}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <AiMock />
          </div>
        </section>

        {/* 7. Use cases */}
        <section id="use-cases" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Built for the way your business talks to customers"
              lead="Pick your kind of business to see how teams use Metawox day to day."
            />
            <UseCaseTabs />
          </div>
        </section>

        {/* 8. How it works */}
        <section id="how-it-works" className="scroll-mt-20 border-t border-border py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading title="Up and running in an afternoon" />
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

        {/* 9. Connect your tools */}
        <section id="tools" className="scroll-mt-20 border-t border-border py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Connect Metawox to the tools you already use"
              lead="Open by design, so your developer or your AI assistant can build on top of your CRM."
            />
            <div className="mt-10 grid gap-px overflow-hidden rounded-2xl bg-border ring-1 ring-border sm:grid-cols-2 lg:grid-cols-4">
              {TOOLS.map((t) => (
                <div key={t.title} className="bg-background p-6">
                  <t.icon className="h-6 w-6 text-primary" aria-hidden="true" />
                  <h3 className="mt-4 font-semibold">{t.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{t.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 10. Plans */}
        <section id="plans" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Plans for every stage"
              lead={
                SHOW_PRICES
                  ? "Prices are per month, before 18% GST."
                  : "Launch pricing is coming soon. Start a free trial today and we will share prices before your trial ends."
              }
            />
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
              <span className="font-semibold">Your monthly cost = your Metawox plan + Meta&apos;s message charges.</span>{" "}
              <span className="text-muted-foreground">
                Meta bills template messages directly to your own WhatsApp Business account. Metawox adds no markup.
                Need more than Pro?{" "}
                <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
                  Talk to us on WhatsApp
                </a>
                .
              </span>
            </div>
          </div>
        </section>

        {/* 11. FAQ */}
        <section id="faq" className="scroll-mt-20 py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
            <div>
              <SectionHeading title="Questions businesses ask us" lead="Something else on your mind? A person will reply." />
              <div className="mt-6 flex flex-wrap gap-3 text-sm">
                <a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
                  Message us on WhatsApp
                </a>
                <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-primary hover:underline">
                  Email {CONTACT_EMAIL}
                </a>
              </div>
            </div>
            <div className="divide-y divide-border border-y border-border">
              {FAQS.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary
                    className={`flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden ${focusRing}`}
                  >
                    {f.q}
                    <span
                      aria-hidden="true"
                      className="text-xl leading-none text-muted-foreground transition-transform group-open:rotate-45 motion-reduce:transition-none"
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-3 leading-7 text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 12. Closing banner */}
        <section className="px-5 pb-20">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 rounded-3xl bg-[#033CAE] px-8 py-12 text-white sm:px-12 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 className="text-3xl font-bold tracking-tight">Give your team one WhatsApp inbox today.</h2>
              <p className="mt-3 text-white/80">Free for 14 days. Set up in an afternoon.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="inline-flex h-12 items-center rounded-lg bg-white px-6 text-sm font-semibold text-[#033CAE] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#033CAE]"
              >
                Start free trial
              </Link>
              <a
                href={DEMO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-12 items-center rounded-lg border border-white/40 px-6 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Book a demo
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* 13. Footer */}
      <footer className="border-t border-border">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 text-sm md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="space-y-3">
            <BrandLockup size={28} />
            <p className="max-w-xs text-muted-foreground">
              WhatsApp CRM and shared inbox for growing businesses. Metawox is a product of Growwlisting.
            </p>
          </div>
          <nav aria-label="Product">
            <h3 className="font-semibold">Product</h3>
            <ul className="mt-3 space-y-2 text-muted-foreground">
              <li><a href="#features" className="hover:text-foreground">Features</a></li>
              <li><a href="#ai" className="hover:text-foreground">AI agent</a></li>
              <li><a href="#use-cases" className="hover:text-foreground">Use cases</a></li>
              <li><a href="#plans" className="hover:text-foreground">Plans</a></li>
            </ul>
          </nav>
          <nav aria-label="Contact">
            <h3 className="font-semibold">Contact</h3>
            <ul className="mt-3 space-y-2 text-muted-foreground">
              <li><a href={DEMO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">WhatsApp +91 83681 40344</a></li>
              <li><a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground">{CONTACT_EMAIL}</a></li>
              <li><Link href="/login" className="hover:text-foreground">Log in</Link></li>
            </ul>
          </nav>
          <nav aria-label="Legal">
            <h3 className="font-semibold">Legal</h3>
            <ul className="mt-3 space-y-2 text-muted-foreground">
              <li><Link href="/privacy" className="hover:text-foreground">Privacy policy</Link></li>
              <li><Link href="/terms" className="hover:text-foreground">Terms of service</Link></li>
            </ul>
          </nav>
        </div>
      </footer>
    </div>
  );
}
