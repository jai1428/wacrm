"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Menu,
  X,
  Inbox,
  Megaphone,
  Workflow,
  Bot,
  KanbanSquare,
  Code2,
  ShoppingBag,
  GraduationCap,
  Building2,
  Stethoscope,
  Plane,
  Scissors,
  TrendingUp,
  Target,
  Headset,
  HelpCircle,
  MessageCircle,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { BrandLockup } from "@/components/layout/brand-logo";
import { DEMO_URL, PRODUCT_PAGES, SOLUTION_PAGES } from "@/content/marketing";
import { BRAND } from "@/lib/brand";

const PRODUCT_ICONS: Record<string, LucideIcon> = {
  "shared-inbox": Inbox,
  broadcasts: Megaphone,
  automations: Workflow,
  "ai-agent": Bot,
  "sales-crm": KanbanSquare,
  "developer-api": Code2,
};

const SOLUTION_ICONS: Record<string, LucideIcon> = {
  "retail-ecommerce": ShoppingBag,
  education: GraduationCap,
  "real-estate": Building2,
  healthcare: Stethoscope,
  travel: Plane,
  "local-services": Scissors,
  "sales-teams": TrendingUp,
  "marketing-teams": Target,
  "support-teams": Headset,
};

type MenuItem = { href: string; label: string; blurb: string; icon: LucideIcon };
type MenuGroup = { title?: string; items: MenuItem[] };
type MenuDef = { id: string; label: string; groups: MenuGroup[]; wide?: boolean };

const MENUS: MenuDef[] = [
  {
    id: "product",
    label: "Product",
    groups: [
      {
        items: PRODUCT_PAGES.map((p) => ({
          href: `/features/${p.slug}`,
          label: p.navLabel,
          blurb: p.navBlurb,
          icon: PRODUCT_ICONS[p.slug] ?? Inbox,
        })),
      },
    ],
  },
  {
    id: "solutions",
    label: "Solutions",
    wide: true,
    groups: [
      {
        title: "By industry",
        items: SOLUTION_PAGES.filter((s) => s.group === "industry").map((s) => ({
          href: `/solutions/${s.slug}`,
          label: s.navLabel,
          blurb: s.navBlurb,
          icon: SOLUTION_ICONS[s.slug] ?? ShoppingBag,
        })),
      },
      {
        title: "By team",
        items: SOLUTION_PAGES.filter((s) => s.group === "team").map((s) => ({
          href: `/solutions/${s.slug}`,
          label: s.navLabel,
          blurb: s.navBlurb,
          icon: SOLUTION_ICONS[s.slug] ?? TrendingUp,
        })),
      },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    groups: [
      {
        items: [
          { href: "/faq", label: "FAQ", blurb: "Answers about WhatsApp API, pricing and setup", icon: HelpCircle },
          { href: "/contact", label: "Contact us", blurb: "Talk to us on WhatsApp", icon: MessageCircle },
          { href: "/privacy", label: "Privacy and security", blurb: "How we protect your data", icon: ShieldCheck },
        ],
      },
    ],
  },
];

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function MenuLink({ item, onNavigate }: { item: MenuItem; onNavigate: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`flex gap-3 rounded-lg p-3 hover:bg-muted ${focusRing}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-sm font-semibold text-foreground">{item.label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{item.blurb}</span>
      </span>
    </Link>
  );
}

export function SiteHeader() {
  const [open, setOpen] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpen(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const close = () => {
    setOpen(null);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-border/70 bg-background/95 backdrop-blur">
      <div ref={navRef} className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/" aria-label={`${BRAND.name} home`} onClick={close} className={focusRing}>
          <BrandLockup size={32} />
        </Link>

        {/* Desktop navigation */}
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {MENUS.map((m) => (
            <div key={m.id} className="relative">
              <button
                type="button"
                aria-expanded={open === m.id}
                aria-controls={`menu-${m.id}`}
                onClick={() => setOpen(open === m.id ? null : m.id)}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground ${focusRing}`}
              >
                {m.label}
                <ChevronDown
                  className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open === m.id ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {(
                <div
                  id={`menu-${m.id}`}
                  hidden={open !== m.id}
                  className={`absolute left-1/2 top-full z-50 mt-2 -translate-x-1/2 rounded-2xl border border-border bg-background p-3 shadow-xl ${
                    m.wide ? "w-[800px]" : "w-[360px]"
                  }`}
                >
                  <div className={m.groups.length > 1 ? "grid grid-cols-[1.6fr_1fr] gap-2" : ""}>
                    {m.groups.map((g, gi) => (
                      <div key={gi}>
                        {g.title && <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{g.title}</p>}
                        <div className={m.groups.length > 1 && gi === 0 ? "grid grid-cols-2" : ""}>
                          {g.items.map((it) => (
                            <MenuLink key={it.href} item={it} onNavigate={close} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
          <Link href="/integrations" className={`rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground ${focusRing}`}>
            Integrations
          </Link>
          <Link href="/pricing" className={`rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground ${focusRing}`}>
            Pricing
          </Link>
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link href="/login" className={`text-sm font-medium text-muted-foreground hover:text-foreground ${focusRing}`}>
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
          <Link
            href="/signup"
            className={`hidden h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] sm:inline-flex ${focusRing}`}
          >
            Start free trial
          </Link>
          <button
            type="button"
            className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border lg:hidden ${focusRing}`}
            aria-expanded={mobileOpen}
            aria-controls="mobile-menu"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileOpen(!mobileOpen)}
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation */}
      {mobileOpen && (
        <nav id="mobile-menu" aria-label="Main" className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-border bg-background px-5 pb-8 lg:hidden">
          {MENUS.map((m) => (
            <div key={m.id} className="border-b border-border py-4">
              <p className="text-sm font-semibold">{m.label}</p>
              {m.groups.map((g, gi) => (
                <div key={gi} className="mt-2">
                  {g.title && <p className="px-3 pt-2 text-xs font-semibold text-muted-foreground">{g.title}</p>}
                  {g.items.map((it) => (
                    <MenuLink key={it.href} item={it} onNavigate={close} />
                  ))}
                </div>
              ))}
            </div>
          ))}
          <div className="flex flex-col gap-1 border-b border-border py-4 text-sm font-semibold">
            <Link href="/integrations" onClick={close} className={`rounded-lg p-3 hover:bg-muted ${focusRing}`}>Integrations</Link>
            <Link href="/pricing" onClick={close} className={`rounded-lg p-3 hover:bg-muted ${focusRing}`}>Pricing</Link>
          </div>
          <div className="mt-5 grid gap-3">
            <Link
              href="/signup"
              onClick={close}
              className={`inline-flex h-11 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground ${focusRing}`}
            >
              Start free trial
            </Link>
            <a
              href={DEMO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex h-11 items-center justify-center rounded-lg border border-border text-sm font-semibold ${focusRing}`}
            >
              Book a demo
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}
