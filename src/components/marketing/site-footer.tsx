import Link from "next/link";
import { MessageCircle, ShieldCheck, Lock } from "lucide-react";
import Image from "next/image";
import {
  COMPANY_NAME,
  DEMO_URL,
  DEMO_WHATSAPP_DISPLAY,
  PRODUCT_PAGES,
  SOLUTION_PAGES,
} from "@/content/marketing";
import { BRAND } from "@/lib/brand";

type FooterLink = { href: string; label: string; external?: boolean };

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Product",
    links: PRODUCT_PAGES.map((p) => ({ href: `/features/${p.slug}`, label: p.navLabel })),
  },
  {
    title: "Solutions",
    links: SOLUTION_PAGES.map((s) => ({ href: `/solutions/${s.slug}`, label: s.navLabel })),
  },
  {
    title: "Integrations",
    links: [
      { href: "/integrations#whatsapp", label: "WhatsApp Business Platform" },
      { href: "/integrations#ai", label: "OpenAI and Anthropic" },
      { href: "/developers", label: "REST API and webhooks" },
      { href: "/developers#mcp", label: "MCP server" },
      { href: "/integrations#data", label: "CSV import" },
      { href: "/integrations", label: "All integrations" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/faq", label: "FAQ" },
      { href: "/pricing", label: "Pricing" },
      { href: "/pricing#message-charges", label: "WhatsApp API charges" },
      { href: "/features/developer-api", label: "Developer API" },
      { href: "/developers", label: "Developer portal" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/contact", label: "Contact us" },
      { href: DEMO_URL, label: "Book a demo", external: true },
      { href: "/signup", label: "Start free trial" },
      { href: "/login", label: "Log in" },
    ],
  },
];

function FooterAnchor({ link }: { link: FooterLink }) {
  const cls =
    "text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm";
  return link.external ? (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={cls}>
      {link.label}
    </a>
  ) : (
    <Link href={link.href} className={cls}>
      {link.label}
    </Link>
  );
}

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-border bg-primary/[0.03]">
      <div className="mx-auto max-w-6xl px-5 pt-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-5">
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <p className="text-sm font-semibold">{col.title}</p>
              <ul className="mt-4 space-y-2.5 text-sm">
                {col.links.map((l) => (
                  <li key={`${col.title}-${l.label}`}>
                    <FooterAnchor link={l} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-6 border-t border-border pt-8 md:flex-row md:items-center md:justify-between">
          <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
            <li className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              Built on the official WhatsApp Business Platform
            </li>
            <li className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" aria-hidden="true" />
              Each business&apos;s data kept separate and encrypted in transit
            </li>
          </ul>
          <a
            href={DEMO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            WhatsApp {DEMO_WHATSAPP_DISPLAY}
          </a>
        </div>

        <div className="mt-12">
          <Image
            src={BRAND.logo.light}
            alt={BRAND.name}
            width={1200}
            height={202}
            className="h-auto w-full max-w-[560px] opacity-90"
          />
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t border-border py-6 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
          <p>
            © {year} {COMPANY_NAME}. {BRAND.name} is a product of {COMPANY_NAME}. All rights reserved.
          </p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li>
              <Link href="/privacy" className="hover:text-foreground">Privacy policy</Link>
            </li>
            <li>
              <Link href="/terms" className="hover:text-foreground">Terms of service</Link>
            </li>
            <li>
              <Link href="/contact" className="hover:text-foreground">Contact</Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
