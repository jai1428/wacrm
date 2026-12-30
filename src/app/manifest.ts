import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

// Web app manifest — lets Metawox be installed to a phone's home
// screen or a desktop dock with the brand icon. Icons live in
// public/ (see the Metawox brand design system).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: BRAND.name,
    short_name: BRAND.name,
    description: `${BRAND.name} — WhatsApp CRM for your team.`,
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    categories: ["business", "productivity"],
    background_color: "#FFFFFF",
    theme_color: BRAND.themeColor,
    icons: [
      { src: BRAND.logo.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: BRAND.logo.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: BRAND.logo.iconMaskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Inbox", url: "/inbox", icons: [{ src: BRAND.logo.icon192, sizes: "192x192" }] },
      { name: "Contacts", url: "/contacts", icons: [{ src: BRAND.logo.icon192, sizes: "192x192" }] },
      { name: "Notifications", url: "/notifications", icons: [{ src: BRAND.logo.icon192, sizes: "192x192" }] },
    ],
  };
}
