import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { DEMO_URL, PRODUCT_PAGES, SITE_URL, type Faq } from "@/content/marketing";

export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function SectionHeading({
  title,
  lead,
  as: Tag = "h2",
}: {
  title: string;
  lead?: string;
  as?: "h1" | "h2";
}) {
  return (
    <div className="max-w-2xl">
      <Tag className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</Tag>
      {lead && <p className="mt-3 text-lg leading-8 text-muted-foreground">{lead}</p>}
    </div>
  );
}

export function TrialButton({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/signup"
      className={`inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-[var(--primary-hover)] ${focusRing} ${className}`}
    >
      Start free trial
    </Link>
  );
}

export function DemoButton({ className = "" }: { className?: string }) {
  return (
    <a
      href={DEMO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-5 text-sm font-semibold hover:bg-muted ${focusRing} ${className}`}
    >
      Book a demo
    </a>
  );
}

/** FAQ list: each question is an H3 so search and AI engines can match it to queries. */
export function FaqList({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="divide-y divide-border border-y border-border">
      {faqs.map((f) => (
        <details key={f.q} className="group py-5">
          <summary
            className={`flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden ${focusRing}`}
          >
            <h3 className="text-base font-semibold">{f.q}</h3>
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
  );
}

export type Crumb = { name: string; href: string };

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((c, i) => (
          <li key={c.href} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
            {i === items.length - 1 ? (
              <span aria-current="page" className="text-foreground">{c.name}</span>
            ) : (
              <Link href={c.href} className="hover:text-foreground">{c.name}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Renders schema.org JSON-LD. Content is our own static data, never user input. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

export function faqSchema(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export function breadcrumbSchema(items: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: `${SITE_URL}${c.href === "/" ? "" : c.href}`,
    })),
  };
}

export function RelatedProducts({ slugs, title = "Related features" }: { slugs: string[]; title?: string }) {
  const items = slugs.map((s) => PRODUCT_PAGES.find((p) => p.slug === s)).filter(Boolean);
  if (items.length === 0) return null;
  return (
    <section className="border-t border-border py-16">
      <div className="mx-auto max-w-6xl px-5">
        <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {items.map((p) => (
            <li key={p!.slug}>
              <Link
                href={`/features/${p!.slug}`}
                className={`block h-full rounded-xl p-5 ring-1 ring-border hover:ring-primary ${focusRing}`}
              >
                <span className="font-semibold">{p!.navLabel}</span>
                <span className="mt-1 block text-sm leading-6 text-muted-foreground">{p!.navBlurb}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function CtaBand() {
  return (
    <section className="px-5 py-16">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 rounded-3xl bg-[#033CAE] px-8 py-12 text-white sm:px-12 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 className="text-3xl font-bold tracking-tight">Give your team one WhatsApp inbox today.</h2>
          <p className="mt-3 text-white/80">Free for 14 days. No card needed. Set up in an afternoon.</p>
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
  );
}
