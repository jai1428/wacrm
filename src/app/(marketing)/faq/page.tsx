import { pageMetadata } from "@/components/marketing/feature-page";
import { Breadcrumbs, CtaBand, FaqList, JsonLd, breadcrumbSchema, faqSchema } from "@/components/marketing/blocks";
import { GENERAL_FAQS, PRICING_FAQS, PRODUCT_PAGES, type Faq } from "@/content/marketing";
import { BRAND } from "@/lib/brand";

export const metadata = pageMetadata({
  title: "WhatsApp CRM and WhatsApp Business API FAQs",
  description:
    `Answers to common questions about ${BRAND.name}, the WhatsApp Business API, message charges, broadcasts, automation, the AI agent and pricing.`,
  path: "/faq",
});

const CRUMBS = [
  { name: "Home", href: "/" },
  { name: "FAQ", href: "/faq" },
];

const SECTIONS: { id: string; heading: string; faqs: Faq[] }[] = [
  { id: "general", heading: `About ${BRAND.name} and the WhatsApp Business API`, faqs: GENERAL_FAQS },
  { id: "pricing", heading: "Pricing and billing", faqs: PRICING_FAQS },
  ...PRODUCT_PAGES.map((p) => ({ id: p.slug, heading: p.navLabel, faqs: p.faqs })),
];

const ALL = SECTIONS.flatMap((s) => s.faqs);

export default function FaqPage() {
  return (
    <>
      <JsonLd data={[breadcrumbSchema(CRUMBS), faqSchema(ALL)]} />
      <section className="border-b border-border bg-primary/[0.035]">
        <div className="mx-auto max-w-4xl px-5 pb-14 pt-10 lg:pt-14">
          <Breadcrumbs items={CRUMBS} />
          <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
            WhatsApp CRM frequently asked questions
          </h1>
          <p className="mt-5 text-lg leading-8 text-muted-foreground">
            Straight answers about {BRAND.name}, the official WhatsApp Business API, message charges and how each
            feature works. Can&apos;t find yours? Message us on WhatsApp and a person will reply.
          </p>
          <nav aria-label="FAQ sections" className="mt-8 flex flex-wrap gap-2 text-sm">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="rounded-full bg-background px-3 py-1.5 font-medium ring-1 ring-border hover:ring-primary">
                {s.heading}
              </a>
            ))}
          </nav>
        </div>
      </section>
      <div className="mx-auto max-w-4xl px-5 py-12">
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-20 py-6">
            <h2 className="mb-4 text-2xl font-bold tracking-tight">{s.heading}</h2>
            <FaqList faqs={s.faqs} />
          </section>
        ))}
      </div>
      <CtaBand />
    </>
  );
}
