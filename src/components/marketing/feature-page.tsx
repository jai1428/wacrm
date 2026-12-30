import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { SITE_NAME, SITE_URL, type MarketingPage } from "@/content/marketing";
import {
  Breadcrumbs,
  CtaBand,
  DemoButton,
  FaqList,
  JsonLd,
  RelatedProducts,
  TrialButton,
  breadcrumbSchema,
  faqSchema,
  type Crumb,
} from "@/components/marketing/blocks";
import { BRAND } from "@/lib/brand";

export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const url = path === "/" ? SITE_URL : `${SITE_URL}${path}`;
  const fullTitle = `${title} | ${SITE_NAME}`;
  return {
    title: { absolute: fullTitle },
    description,
    alternates: { canonical: url },
    openGraph: {
      title: fullTitle,
      description,
      url,
      siteName: SITE_NAME,
      type: "website",
      locale: "en_IN",
      images: [{ url: BRAND.logo.light, width: 1200, height: 202, alt: SITE_NAME }],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description },
  };
}

export function FeaturePage({ page, crumbs }: { page: MarketingPage; crumbs: Crumb[] }) {
  return (
    <>
      <JsonLd data={[breadcrumbSchema(crumbs), faqSchema(page.faqs)]} />

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[linear-gradient(180deg,rgba(10,95,214,0.08),transparent)]"
        />
        <div className="mx-auto max-w-6xl px-5 pb-16 pt-10 lg:pt-14">
          <Breadcrumbs items={crumbs} />
          <h1 className="mt-6 max-w-4xl text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl">{page.h1}</h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-muted-foreground">{page.intro}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <TrialButton />
            <DemoButton />
            {page.slug === "developer-api" && (
              <Link
                href="/developers"
                className="inline-flex h-11 items-center justify-center rounded-lg px-3 text-sm font-semibold text-primary hover:underline"
              >
                Read the developer docs
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Sections: H2 per section, H3 per point */}
      {page.sections.map((s, i) => (
        <section key={s.heading} className={`py-16 ${i % 2 === 1 ? "bg-primary/[0.035]" : ""}`}>
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{s.heading}</h2>
              <p className="mt-3 leading-7 text-muted-foreground">{s.body}</p>
            </div>
            <ul className="grid gap-6 sm:grid-cols-2">
              {s.points.map((p) => (
                <li key={p.title} className="flex gap-3">
                  <Check className="mt-1 h-5 w-5 shrink-0 text-brand-green" aria-hidden="true" />
                  <div>
                    <h3 className="font-semibold">{p.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{p.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      {/* FAQ */}
      <section className="border-t border-border py-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Frequently asked questions</h2>
          <FaqList faqs={page.faqs} />
        </div>
      </section>

      <RelatedProducts slugs={page.related} />
      <CtaBand />
    </>
  );
}
