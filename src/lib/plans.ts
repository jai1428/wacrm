/**
 * Public plan catalogue shown on the landing page.
 *
 * Prices are not final yet (they will be set in the P&L), so
 * SHOW_PRICES is false and the landing page shows "Launch pricing
 * coming soon" instead of numbers. To publish prices, fill in
 * `monthlyInr` for each plan and set SHOW_PRICES to true.
 */
export const SHOW_PRICES = false;

export type PublicPlan = {
  id: "starter" | "growth" | "pro";
  name: string;
  forWho: string;
  monthlyInr: number | null;
  features: string[];
  highlighted?: boolean;
};

export const PUBLIC_PLANS: PublicPlan[] = [
  {
    id: "starter",
    name: "Starter",
    forWho: "For a shop or a solo founder getting WhatsApp under control.",
    monthlyInr: null,
    features: [
      "Shared inbox for 2 team members",
      "Contacts, tags and notes",
      "Broadcasts with approved templates",
      "Quick replies and basic automations",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    forWho: "For teams that sell and support on WhatsApp every day.",
    monthlyInr: null,
    highlighted: true,
    features: [
      "Everything in Starter, for 5 team members",
      "Sales pipelines and deals",
      "Automations and chat flows",
      "AI agent that drafts and sends replies",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    forWho: "For larger teams and businesses connecting other tools.",
    monthlyInr: null,
    features: [
      "Everything in Growth, for 15 team members",
      "Higher broadcast and AI limits",
      "API keys and webhooks",
      "Priority support and an onboarding call",
    ],
  },
];
