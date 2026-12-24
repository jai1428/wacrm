import type { MetadataRoute } from "next";

// Web app manifest — lets Metawox be installed to a phone's home
// screen or a desktop dock with the brand icon. Icons live in
// public/ (see the Metawox brand design system).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "Metawox",
    short_name: "Metawox",
    description: "Metawox — WhatsApp CRM for your team.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    categories: ["business", "productivity"],
    background_color: "#FFFFFF",
    theme_color: "#0A5FD6",
    icons: [
      { src: "/metawox-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/metawox-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/metawox-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Inbox", url: "/inbox", icons: [{ src: "/metawox-icon-192.png", sizes: "192x192" }] },
      { name: "Contacts", url: "/contacts", icons: [{ src: "/metawox-icon-192.png", sizes: "192x192" }] },
      { name: "Notifications", url: "/notifications", icons: [{ src: "/metawox-icon-192.png", sizes: "192x192" }] },
    ],
  };
}
