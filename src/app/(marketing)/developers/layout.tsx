import { DevNav, type DevNavItem } from "@/components/developers/dev-nav";
import { ENDPOINT_GROUPS } from "@/lib/developers/spec";
import { BRAND } from "@/lib/brand";

const NAV: DevNavItem[] = [
  {
    href: "/developers",
    label: "Get started",
    children: [
      { href: "#quick-start", label: "Quick start" },
      { href: "#authentication", label: "API keys" },
      { href: "#scopes", label: "Scopes" },
      { href: "#errors", label: "Errors" },
      { href: "#rate-limits", label: "Rate limits" },
      { href: "#pagination", label: "Pagination" },
      { href: "#downloads", label: "OpenAPI and Postman" },
    ],
  },
  {
    href: "/developers/reference",
    label: "API reference",
    children: ENDPOINT_GROUPS.map((g) => ({ href: `#${g.id}`, label: g.title })),
  },
  {
    href: "/developers/webhooks",
    label: "Webhooks",
    children: [
      { href: "#setup", label: "Add an endpoint" },
      { href: "#events", label: "Events" },
      { href: "#payload", label: "What you receive" },
      { href: "#signatures", label: "Check the signature" },
      { href: "#delivery", label: "Delivery rules" },
    ],
  },
];

/** Developer portal (roadmap #42): sidebar beside each page. */
export default function DevelopersLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-10 lg:flex-row lg:gap-12">
      <aside className="lg:w-52 lg:shrink-0">
        <div className="lg:sticky lg:top-24">
          <p className="mb-3 px-2.5 text-xs font-semibold text-muted-foreground">{BRAND.name} developers</p>
          <DevNav items={NAV} />
        </div>
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
