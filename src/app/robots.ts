import type { MetadataRoute } from "next";
import { SITE_URL } from "@/content/marketing";

const APP_PATHS = [
  "/api/",
  "/admin",
  "/dashboard",
  "/inbox",
  "/contacts",
  "/pipelines",
  "/broadcasts",
  "/automations",
  "/flows",
  "/agents",
  "/notifications",
  "/settings",
  "/login",
  "/signup",
  "/join",
  "/q/",
  "/auth/",
  "/forgot-password",
  "/reset-password",
];

export default function robots(): MetadataRoute.Robots {
  return {
    // Search engines and AI answer engines (GPTBot, ClaudeBot, PerplexityBot,
    // Google-Extended) may read the public marketing pages.
    rules: [{ userAgent: "*", allow: "/", disallow: APP_PATHS }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
