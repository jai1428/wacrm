import Link from "next/link";
import { MessageCircle, CalendarCheck, LifeBuoy } from "lucide-react";
import { pageMetadata } from "@/components/marketing/feature-page";
import { Breadcrumbs, JsonLd, breadcrumbSchema } from "@/components/marketing/blocks";
import { DEMO_URL, DEMO_WHATSAPP, DEMO_WHATSAPP_DISPLAY, SITE_URL } from "@/content/marketing";
import { BRAND } from "@/lib/brand";

export const metadata = pageMetadata({
  title: `Contact ${BRAND.name}: Talk to Us on WhatsApp`,
  description:
    `Talk to the ${BRAND.name} team on WhatsApp for a demo, help choosing a plan, or support connecting your WhatsApp Business number.`,
  path: "/contact",
});

const CRUMBS = [
  { name: "Home", href: "/" },
  { name: "Contact", href: "/contact" },
];

const wa = (text: string) => `https://wa.me/${DEMO_WHATSAPP}?text=${encodeURIComponent(text)}`;

const OPTIONS = [
  {
    icon: CalendarCheck,
    title: "Book a demo",
    body: `See ${BRAND.name} with your own use case in a short call.`,
    cta: "Book a demo on WhatsApp",
    href: DEMO_URL,
  },
  {
    icon: MessageCircle,
    title: "Talk to sales",
    body: "Questions about plans, team size or larger setups.",
    cta: "Message sales on WhatsApp",
    href: wa(`Hi, I have a question about ${BRAND.name} plans.`),
  },
  {
    icon: LifeBuoy,
    title: "Get setup help",
    body: "Help connecting your WhatsApp Business number or templates.",
    cta: "Ask for setup help",
    href: wa(`Hi, I need help setting up ${BRAND.name}.`),
  },
];

export default function ContactPage() {
  return (
    <>
      <JsonLd
        data={[
          breadcrumbSchema(CRUMBS),
          {
            "@context": "https://schema.org",
            "@type": "ContactPage",
            url: `${SITE_URL}/contact`,
            about: { "@id": `${SITE_URL}/#organization` },
          },
        ]}
      />
      <section className="border-b border-border bg-primary/[0.035]">
        <div className="mx-auto max-w-6xl px-5 pb-14 pt-10 lg:pt-14">
          <Breadcrumbs items={CRUMBS} />
          <h1 className="mt-6 max-w-3xl text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
            Contact {BRAND.name}
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">
            The fastest way to reach us is WhatsApp, at {DEMO_WHATSAPP_DISPLAY}. Pick what you need below and a
            person from our team will reply.
          </p>
        </div>
      </section>
      <section className="py-14">
        <ul className="mx-auto grid max-w-6xl gap-6 px-5 md:grid-cols-3">
          {OPTIONS.map((o) => (
            <li key={o.title} className="flex flex-col rounded-2xl p-7 ring-1 ring-border">
              <o.icon className="h-7 w-7 text-primary" aria-hidden="true" />
              <h2 className="mt-4 text-xl font-bold">{o.title}</h2>
              <p className="mt-2 flex-1 leading-7 text-muted-foreground">{o.body}</p>
              <a
                href={o.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {o.cta}
              </a>
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-10 max-w-6xl px-5 text-sm text-muted-foreground">
          Already a customer? <Link href="/login" className="font-semibold text-primary hover:underline">Log in</Link> to
          your workspace. Looking for answers first? Read the <Link href="/faq" className="font-semibold text-primary hover:underline">FAQ</Link>.
        </p>
      </section>
    </>
  );
}
