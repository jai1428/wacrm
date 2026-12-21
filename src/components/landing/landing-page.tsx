import Link from "next/link";
import {
  Inbox,
  Megaphone,
  Workflow,
  Bot,
  KanbanSquare,
  Users,
  Check,
  CheckCheck,
} from "lucide-react";
import { BrandLockup } from "@/components/layout/brand-logo";
import { PUBLIC_PLANS, SHOW_PRICES } from "@/lib/plans";

const CONTACT_EMAIL = "likejai@gmail.com";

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
        <span className="ml-3 text-xs text-muted-foreground">Inbox · 3 open chats</span>
      </div>
      <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[190px_1fr]">
        <ul className="border-r border-border">
          {chats.map((c) => (
            <li
              key={c.name}
              className={`border-b border-border px-3 py-3 ${c.active ? "bg-primary/[0.07]" : ""}`}
            >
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
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <div>
              <div className="text-[13px] font-semibold">Priya Sharma</div>
              <div className="text-[11px] text-muted-foreground">+91 98xxx xxx21 · Assigned to Ravi</div>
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
              <span className="font-medium text-foreground">AI draft:</span> Noted! Cake booked for Saturday,
              4 pm, with &quot;Happy birthday Aai&quot;. Total ₹850.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------- */
/* Sections                                       */
/* ---------------------------------------------- */

const FEATURES = [
  {
    icon: Inbox,
    title: "One inbox for the whole team",
    body: "Every WhatsApp chat lands in one place. Assign chats, leave internal notes and see who replied, from any laptop or phone.",
  },
  {
    icon: Megaphone,
    title: "Broadcasts that reach people",
    body: "Send offers, reminders and updates to the right customers with Meta-approved templates, and see who received and read them.",
  },
  {
    icon: Workflow,
    title: "Automations and chat flows",
    body: "Greet new customers, collect details and follow up after a few days without anyone remembering to do it.",
  },
  {
    icon: Bot,
    title: "AI replies you can trust",
    body: "An AI agent answers from your own price list and FAQs, or drafts a reply for your team to check before sending.",
  },
  {
    icon: KanbanSquare,
    title: "Leads and deals in a pipeline",
    body: "Move every enquiry from new lead to paid, with the full chat history attached to the deal.",
  },
  {
    icon: Users,
    title: "Roles for every teammate",
    body: "Owners, admins, agents and viewers each see what they need, and nothing that belongs to another business.",
  },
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

const STEPS = [
  { title: "Create your account", body: "Sign up with your email. Your 14-day trial starts straight away." },
  {
    title: "Connect your WhatsApp number",
    body: "Link your WhatsApp Business number through Meta's official connection. We help you through it.",
  },
  {
    title: "Start replying as a team",
    body: "Invite your staff, import contacts and send your first broadcast the same day.",
  },
];

const FAQS = [
  {
    q: "Do I need the WhatsApp Business API?",
    a: "Yes. Metawox runs on Meta's official WhatsApp Business Platform, so your number is safe from bans that unofficial tools risk. We guide you through connecting it.",
  },
  {
    q: "Who pays for WhatsApp messages?",
    a: "Meta charges per template message (marketing, utility, authentication) and bills your own WhatsApp Business account directly. Metawox adds no markup on those charges. Replies inside a customer's 24-hour window are free within Meta's limits.",
  },
  {
    q: "Can I keep my current WhatsApp number?",
    a: "Yes, as long as it can be moved to the WhatsApp Business API. A number used on the WhatsApp app has to be moved over, and we explain what that means before you switch.",
  },
  {
    q: "Is my customers' data safe?",
    a: "Each business's data is kept separate at the database level, traffic is encrypted, and access tokens are stored encrypted. Read our privacy policy for details.",
  },
  {
    q: "Can I cancel any time?",
    a: "Yes. There is no lock-in: cancel whenever you like and keep access until the end of the period you paid for.",
  },
];

function SectionHeading({ id, title, lead }: { id?: string; title: string; lead?: string }) {
  return (
    <div className="max-w-2xl">
      <h2 id={id} className="text-3xl font-bold tracking-tight sm:text-4xl">
        {title}
      </h2>
      {lead && <p className="mt-3 text-lg leading-8 text-muted-foreground">{lead}</p>}
    </div>
  );
}

function PrimaryCta({ children = "Start free trial" }: { children?: React.ReactNode }) {
  return (
    <Link
      href="/signup"
      className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {children}
    </Link>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="Metawox home">
            <BrandLockup size={32} />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#plans" className="hover:text-foreground">Plans</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className="text-sm font-medium text-muted-foreground hover:text-foreground">
              Log in
            </Link>
            <PrimaryCta />
          </div>
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[linear-gradient(180deg,rgba(10,95,214,0.08),transparent)]"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
            <div>
              <h1 className="text-[2.6rem] font-extrabold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
                Run your business on WhatsApp, together.
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">
                Metawox gives your team one shared WhatsApp inbox, broadcasts, automations and AI replies,
                built on the official WhatsApp Business Platform for growing Indian businesses.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <PrimaryCta />
                <a
                  href="#how-it-works"
                  className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  See how it works
                </a>
              </div>
              <ul className="mt-8 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
                {["14-day free trial", "No card needed to start", "Official WhatsApp Business API", "No markup on Meta's charges"].map(
                  (t) => (
                    <li key={t} className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-brand-green" aria-hidden="true" />
                      {t}
                    </li>
                  ),
                )}
              </ul>
            </div>
            <InboxMock />
          </div>
        </section>

        {/* Problems */}
        <section className="border-y border-border bg-primary/[0.035] py-20">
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

        {/* Features */}
        <section id="features" className="scroll-mt-20 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Everything your team needs to sell and support on WhatsApp"
              lead="One product instead of a phone, a spreadsheet and a bulk-messaging tool."
            />
            <dl className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <div key={f.title}>
                  <dt className="flex items-center gap-3 font-semibold">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <f.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    {f.title}
                  </dt>
                  <dd className="mt-3 leading-7 text-muted-foreground">{f.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-20 border-t border-border py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading title="Up and running in an afternoon" />
            <ol className="mt-12 grid gap-8 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative border-t-2 border-primary pt-5">
                  <span className="text-sm font-semibold text-primary">Step {i + 1}</span>
                  <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 leading-7 text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-20">
          <div className="mx-auto max-w-6xl px-5">
            <SectionHeading
              title="Plans for every stage"
              lead={
                SHOW_PRICES
                  ? "Prices are per month, before 18% GST. WhatsApp message charges are paid to Meta directly."
                  : "Launch pricing is coming soon. Start a free trial today and we will share prices before your trial ends."
              }
            />
            <div className="mt-10 grid gap-6 lg:grid-cols-3">
              {PUBLIC_PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-2xl bg-background p-7 ${
                    plan.highlighted ? "ring-2 ring-primary" : "ring-1 ring-border"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-bold">{plan.name}</h3>
                    {plan.highlighted && (
                      <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                        Recommended
                      </span>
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
                    className={`mt-8 inline-flex h-11 items-center justify-center rounded-lg text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
            <SectionHeading
              title="Questions businesses ask us"
              lead="Something else on your mind? Write to us and a person will reply."
            />
            <div className="divide-y divide-border border-y border-border">
              {FAQS.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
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

        {/* Final CTA */}
        <section className="px-5 pb-20">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 rounded-3xl bg-[var(--brand-blue-deep,#033CAE)] px-8 py-12 text-white sm:px-12 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 className="text-3xl font-bold tracking-tight">Give your team one WhatsApp inbox today.</h2>
              <p className="mt-3 text-white/80">Free for 14 days. Set up in an afternoon.</p>
            </div>
            <Link
              href="/signup"
              className="inline-flex h-12 items-center rounded-lg bg-white px-6 text-sm font-semibold text-[#033CAE] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#033CAE]"
            >
              Start free trial
            </Link>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <BrandLockup size={28} />
            <p>Metawox is a product of Growwlisting.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/privacy" className="hover:text-foreground">Privacy policy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms of service</Link>
            <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground">Contact</a>
            <Link href="/login" className="hover:text-foreground">Log in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
