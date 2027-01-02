/**
 * The page title is the page's name in the menu (Sidebar catalogue), so
 * every page, including newer ones, shows its own translated name.
 * Longest matching path wins (/inbox/calls before /inbox).
 */
const PAGE_TITLES: [string, string][] = [
  ["/inbox/comments", "comments"],
  ["/inbox/calls", "calls"],
  ["/dashboard", "dashboard"],
  ["/reports", "reports"],
  ["/inbox", "inbox"],
  ["/notifications", "notifications"],
  ["/contacts", "contacts"],
  ["/companies", "companies"],
  ["/pipelines", "pipelines"],
  ["/products", "products"],
  ["/quotes", "quotes"],
  ["/broadcasts", "broadcasts"],
  ["/insights", "insights"],
  ["/ads", "ads"],
  ["/forms", "forms"],
  ["/links", "links"],
  ["/templates", "templates"],
  ["/automations", "automations"],
  ["/flows", "flows"],
  ["/agents", "aiAgents"],
  ["/connections", "integrations"],
  ["/partner", "clients"],
  ["/wallet", "wallet"],
  ["/help", "help"],
  ["/settings", "settings"],
];

export function pageTitleKey(pathname: string): string {
  const match = PAGE_TITLES.find(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  return match ? match[1] : "dashboard";
}
