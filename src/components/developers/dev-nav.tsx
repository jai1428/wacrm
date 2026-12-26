"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type DevNavItem = { href: string; label: string; children?: { href: string; label: string }[] };

/** Left-hand navigation for the developer portal. */
export function DevNav({ items }: { items: DevNavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Developer portal" className="text-sm">
      <ul className="space-y-1">
        {items.map((item) => {
          const active = pathname === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-md px-2.5 py-1.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active ? "bg-primary-soft text-primary" : "text-foreground hover:bg-muted"
                }`}
              >
                {item.label}
              </Link>
              {active && item.children && (
                <ul className="mb-2 ml-2.5 mt-1 hidden space-y-0.5 border-l border-border pl-3 lg:block">
                  {item.children.map((c) => (
                    <li key={c.href}>
                      <a href={c.href} className="block py-1 text-muted-foreground hover:text-foreground">
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
