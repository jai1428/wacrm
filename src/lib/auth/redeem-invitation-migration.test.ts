import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = join(process.cwd(), "supabase", "migrations");

const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => ({ name, sql: readFileSync(join(migrationsDir, name), "utf8") }));

const tablesWithoutDomainData = new Set([
  "profiles",
  "account_invitations",
  "member_presence",
  "pending_message_statuses",
  // Created automatically for every workspace (070, 071); money and
  // history live in payments and wallet_ledger, which are checked.
  "subscriptions",
  "wallets",
  // Personal inbox settings (075): pins and saved views, not business data.
  "conversation_pins",
  "inbox_views",
  // Team setup and routing settings (076): no customer data.
  "teams",
  "team_members",
  "routing_settings",
  "routing_state",
  // Lead tracking (080): dispositions are seeded for every workspace (so
  // they can't count as data), and history only exists for contacts,
  // which are already checked.
  "lead_dispositions",
  "contact_events",
  // Saved segments (081) are filter settings, not customer data.
  "contact_segments",
  // Activity log (086): history of changes, not business data.
  "activity_log",
  // Template quality history (126) only exists for templates, which are checked.
  "template_quality_history",
  // A/B tests (130) only exist alongside broadcasts, which are checked.
  "broadcast_experiments",
  "experiment_holdouts",
  // Advisor (131): advice written from reports, and its schedule. No customer data.
  "advisor_reports",
  "advisor_settings",
  // Product catalog (132): what the business sells, not customer data.
  "products",
  // Quotations (133): the workspace's quotations and their settings.
  "quote_settings",
  "quotations",
  // Security & privacy settings (098): no customer data.
  "account_security",
  // AI switches (087) are settings; insights only exist for conversations,
  // which are already checked.
  "ai_features",
  "conversation_insights",
  // Ad clicks and conversions (088) only exist for contacts, which are
  // already checked; the settings are settings.
  "ad_clicks",
  "ad_conversion_settings",
  "ad_conversion_events",
  // Form sends and responses (089) only exist for forms, which are checked.
  "wa_form_sends",
  "wa_form_responses",
  // Incoming webhook request log (090) only exists for hooks, which are checked.
  "inbound_hook_events",
  // Bookings and their reminders (091) only exist for contacts, which are checked.
  "bookings",
  "booking_reminders",
  // Shipments (092) only exist for webhooks, which are checked; the Shiprocket
  // API user is integration settings.
  "shipments",
  "shiprocket_accounts",
  // Store orders and abandoned carts (093) only exist for webhooks and contacts, which are checked.
  "store_orders",
  "store_carts",
  // CRM sync (094): integration settings and links for contacts, which are checked.
  "crm_connections",
  "crm_links",
  // Website chat (095): settings and anonymous visitor chats.
  "web_chat_settings",
  "web_chat_sessions",
  // Push devices (096) belong to a person; they are removed with the account.
  "push_subscriptions",
  // Instagram comments (102) only exist for a connected Instagram account,
  // which is checked; auto-reply rules are settings.
  "instagram_comments",
  "instagram_comment_rules",
  // WhatsApp calls (103) only exist for a WhatsApp connection, which is checked.
  "whatsapp_calls",
  // Voice AI agent settings (110): settings, no customer data.
  "voice_agent_settings",
  // Comment -> WhatsApp hand-offs (112): rows tied to comments in the same workspace.
  "social_handoffs",
  // Ad spend (113): the ad account link and Meta spend figures, no customer data.
  "ad_spend_settings",
  "ad_spend_daily",
  // Meta Lead Ads (115): form settings for the connected Page and the leads
  // received, which only exist for that Page (checked).
  "lead_ad_forms",
  "lead_ad_leads",
  // AI briefs of open chats (116) only exist for conversations, which are checked.
  "conversation_briefs",
  // AI controls (118): access and limit settings, no customer data. AI use is
  // in ai_usage_log, which is checked.
  "ai_controls",
  // Report targets (121): monthly numbers to aim for, no customer data.
  "report_targets",
  "deal_stage_events",
  "report_settings",
  "report_daily",
  "saved_reports",
  "report_digests",
  "report_digest_runs",
]);

function accountScopedTables(): Set<string> {
  const tables = new Set<string>();
  const accountForeignKey = /\baccount_id\s+uuid\b[^,;]*references\s+(?:public\.)?accounts\s*\(\s*id\s*\)/i;
  const tableName = /(?:create\s+table(?:\s+if\s+not\s+exists)?|alter\s+table)\s+(?:public\.)?(\w+)/i;
  for (const { sql } of migrations) {
    for (const statement of sql.split(";")) {
      if (!accountForeignKey.test(statement)) continue;
      const match = statement.match(tableName);
      if (match) tables.add(match[1].toLowerCase());
    }
  }
  return tables;
}

function latestFunctionBody(functionName: string): string {
  const header = new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${functionName}\\s*\\(`, "i");
  const latest = migrations.filter(({ sql }) => header.test(sql)).at(-1);
  if (!latest) throw new Error(`${functionName} is not defined in any migration`);
  const start = latest.sql.search(header);
  const bodyStart = latest.sql.indexOf("$$", start);
  const bodyEnd = latest.sql.indexOf("$$", bodyStart + 2);
  return latest.sql.slice(bodyStart + 2, bodyEnd);
}

describe("redeem_invitation migration", () => {
  const body = latestFunctionBody("redeem_invitation");

  it("finds the account-scoped tables it is meant to guard", () => {
    const tables = accountScopedTables();
    expect(tables).toContain("contacts");
    expect(tables).toContain("api_keys");
    expect(tables).toContain("quick_replies");
  });

  it("checks every account-scoped table for data before deleting the old account", () => {
    const missing = [...accountScopedTables()]
      .filter((table) => !tablesWithoutDomainData.has(table))
      .filter((table) => !new RegExp(`from\\s+${table}\\s+where\\s+account_id\\s*=\\s*v_old_account_id`, "i").test(body));
    expect(missing).toEqual([]);
  });

  it("refuses when the old account has other members", () => {
    expect(body).toMatch(/from\s+profiles\s+where\s+account_id\s*=\s*v_old_account_id\s+and\s+user_id\s*<>\s*v_caller_id/i);
  });
});

describe("member RPC migrations", () => {
  it.each(["set_member_role", "remove_account_member", "transfer_account_ownership"])(
    "%s locks the caller and target profiles in user_id order",
    (functionName) => {
      expect(latestFunctionBody(functionName)).toMatch(
        /from\s+profiles\s+where\s+user_id\s+in\s*\(\s*auth\.uid\(\),\s*p_\w+\s*\)\s+order\s+by\s+user_id\s+for\s+update/i,
      );
    },
  );
});
