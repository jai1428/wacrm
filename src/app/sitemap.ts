import type { MetadataRoute } from "next";
import { PRODUCT_PAGES, SITE_URL, SOLUTION_PAGES } from "@/content/marketing";

// Public marketing pages only. App routes are disallowed in robots.ts.
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-21");
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly" | "yearly" = "monthly") => ({
    url: path === "/" ? SITE_URL : `${SITE_URL}${path}`,
    lastModified,
    changeFrequency,
    priority,
  });
  return [
    page("/", 1, "weekly"),
    page("/pricing", 0.9, "weekly"),
    ...PRODUCT_PAGES.map((p) => page(`/features/${p.slug}`, 0.8)),
    ...SOLUTION_PAGES.map((p) => page(`/solutions/${p.slug}`, 0.7)),
    page("/integrations", 0.7),
    page("/developers", 0.6),
    page("/developers/reference", 0.5),
    page("/developers/webhooks", 0.5),
    page("/faq", 0.6),
    page("/contact", 0.5),
    page("/privacy", 0.2, "yearly"),
    page("/terms", 0.2, "yearly"),
  ];
}
