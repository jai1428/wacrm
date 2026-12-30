import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { PlanCards } from "@/components/landing/landing-page";
import { pageMetadata } from "@/components/marketing/feature-page";
import {
  Breadcrumbs,
  CtaBand,
  FaqList,
  JsonLd,
  breadcrumbSchema,
  faqSchema,
} from "@/components/marketing/blocks";
import { PRICING_FAQS } from "@/content/marketing";
import { SHOW_PRICES } from "@/lib/plans";
import { BRAND } from "@/lib/brand";

export const metadata = pageMetadata({
  title: "WhatsApp CRM Pricing and WhatsApp Business API Charges",
  description:
    `Compare ${BRAND.name} plans for small teams to growing businesses. See what is included, how Meta's WhatsApp Business API message charges work, and start a 14-day free trial.`,
  path: "/pricing",
});

const CRUMBS = [
  { name: "Home", href: "/" },
  { name: "Pricing", href: "/pricing" },
];

type Cell = boolean | string;
const COMPARE: { group: string; rows: { label: string; values: [Cell, Cell, Cell] }[] }[] = [
  {
    group: "Team inbox",
    rows: [
      { label: "Team members included", values: ["2", "5", "15"] },
      { label: "Shared WhatsApp inbox", values: [true, true, true] },
      { label: "Chat assignment and internal notes", values: [true, true, true] },
      { label: "Quick replies", values: [true, true, true] },
    ],
  },
  {
    group: "Marketing",
    rows: [
      { label: "Broadcasts with approved templates", values: [true, true, true] },
      { label: "Template builder and Meta sync", values: [true, true, true] },
      { label: "Contacts, tags and custom fields", values: [true, true, true] },
    ],
  },
  {
    group: "Automation and AI",
    rows: [
      { label: "Basic automations", values: [true, true, true] },
      { label: "Advanced automations and chat flows", values: [false, true, true] },
      { label: "AI agent (AI wallet or your own key)", values: [false, true, true] },
    ],
  },
  {
    group: "Sales",
    rows: [
      { label: "Pipelines and deals", values: [false, true, true] },
      { label: "Live dashboard", values: [true, true, true] },
    ],
  },
  {
    group: "Developers and support",
    rows: [
      { label: "REST API keys and webhooks", values: [false, false, true] },
      { label: "Priority support and onboarding call", values: [false, false, true] },
    ],
  },
];

function CellValue({ v }: { v: Cell }) {
  if (typeof v === "string") return <span className="font-medium">{v}</span>;
  return v ? (
    <Check className="mx-auto h-5 w-5 text-brand-green" aria-label="Included" />
  ) : (
    <Minus className="mx-auto h-5 w-5 text-muted-foreground/60" aria-label="Not included" />
  );
}

export default function PricingPage() {
  return (
    <>
      <JsonLd data={[breadcrumbSchema(CRUMBS), faqSchema(PRICING_FAQS)]} />

      <section className="border-b border-border bg-primary/[0.035]">
        <div className="mx-auto max-w-6xl px-5 pb-16 pt-10 lg:pt-14">
          <Breadcrumbs items={CRUMBS} />
          <h1 className="mt-6 max-w-3xl text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
            WhatsApp CRM pricing for every stage of your business
          </h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-muted-foreground">
            {SHOW_PRICES
              ? `Pick a ${BRAND.name} plan for your team size. Prices are per month, before 18% GST. Meta bills WhatsApp message charges to your own account, and ${BRAND.name}'s per-message fee comes from your message wallet.`
              : `${BRAND.name} has three plans, Starter, Growth and Pro, sized by team and features. Launch prices are coming soon: start a free trial today and we will share prices before your trial ends. Messages and AI are paid separately, from two prepaid wallets, so plan prices never hide usage costs.`}
          </p>
          <h2 className="sr-only">{BRAND.name} plans</h2>
          <PlanCards />
        </div>
      </section>

      <section className="py-16">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Compare {BRAND.name} plans</h2>
          <div className="mt-8 overflow-x-auto rounded-2xl ring-1 ring-border">
            <table className="w-full min-w-[640px] text-sm">
              <caption className="sr-only">Features included in each {BRAND.name} plan</caption>
              <thead className="bg-muted/60">
                <tr>
                  <th scope="col" className="px-5 py-4 text-left font-semibold">Feature</th>
                  <th scope="col" className="w-32 px-5 py-4 font-semibold">Starter</th>
                  <th scope="col" className="w-32 px-5 py-4 font-semibold text-primary">Growth</th>
                  <th scope="col" className="w-32 px-5 py-4 font-semibold">Pro</th>
                </tr>
              </thead>
              {COMPARE.map((g) => (
                <tbody key={g.group} className="divide-y divide-border border-t border-border">
                  <tr>
                    <th scope="colgroup" colSpan={4} className="bg-muted/30 px-5 py-3 text-left text-xs font-semibold text-muted-foreground">
                      {g.group}
                    </th>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={r.label}>
                      <th scope="row" className="px-5 py-3.5 text-left font-normal">{r.label}</th>
                      {r.values.map((v, i) => (
                        <td key={i} className="px-5 py-3.5 text-center">
                          <CellValue v={v} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </div>
      </section>

      <section id="message-charges" className="scroll-mt-20 border-t border-border bg-primary/[0.035] py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">How WhatsApp Business API charges work</h2>
            <p className="mt-3 leading-7 text-muted-foreground">
              Meta bills its message charges to your own WhatsApp Business account, at Meta&apos;s published rates.
              On each template message, {BRAND.name} adds a platform fee of 10% of Meta&apos;s rate, paid from your{' '}
              {BRAND.name} message wallet. Before a broadcast you see both: what Meta will charge and the {BRAND.name} fee.
            </p>
            <h3 className="mt-6 font-semibold">Two wallets, kept apart</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              The message wallet pays the {BRAND.name} fee on template messages. The AI wallet pays for {BRAND.name} AI.
              Each pauses its own sending when empty, and neither can use the other&apos;s balance. Using your own AI
              key? Then AI needs no wallet. The minimum recharge is ₹500.
            </p>
            <h3 className="mt-6 font-semibold">{BRAND.name} AI is charged by tokens</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              1 credit = 1,000 tokens. Each reply counts what the AI reads (your instructions, the matching parts of
              your knowledge base and the recent chat) plus what it writes, the way OpenAI, Anthropic and Google count
              usage. A reply that reads 1,400 tokens and writes 100 uses 1.5 credits.
            </p>
            <h3 className="mt-6 font-semibold">Alerts before you run out</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              A usage bar turns yellow at 70% used, orange at 80% and amber at 90%, when you and your admins get an
              alert. At 100% it turns red and that wallet&apos;s service pauses, so recharge in advance.
            </p>
          </div>
          <ul className="grid gap-6 sm:grid-cols-2">
            <li>
              <h3 className="font-semibold">Marketing templates</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Offers, launches and re-engagement messages. Charged per message delivered, at Meta&apos;s rate for the recipient&apos;s country.</p>
            </li>
            <li>
              <h3 className="font-semibold">Utility templates</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Order updates, reminders and confirmations. Charged per message delivered, at a much lower rate than marketing.</p>
            </li>
            <li>
              <h3 className="font-semibold">Authentication templates</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">One-time passwords and login codes, charged per message by Meta.</p>
            </li>
            <li>
              <h3 className="font-semibold">Replies within 24 hours</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Each number gets 1,000 free replies a month inside the 24-hour window. After that, Meta charges per reply.</p>
            </li>
          </ul>
        </div>
        <p className="mx-auto mt-8 max-w-6xl px-5 text-sm text-muted-foreground">
          Meta sets and changes these rates. Check Meta&apos;s current WhatsApp Business Platform pricing for your country before planning a large campaign.
        </p>
      </section>

      <section className="border-t border-border py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Pricing questions</h2>
            <p className="mt-3 text-sm">
              <Link href="/faq" className="font-semibold text-primary hover:underline">See all FAQs</Link>
            </p>
          </div>
          <FaqList faqs={PRICING_FAQS} />
        </div>
      </section>

      <CtaBand />
    </>
  );
}
