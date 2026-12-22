"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { UsageBar } from "@/components/wallets/usage-bar";
import { cn } from "@/lib/utils";
import {
  LEVEL_STYLE,
  walletLevel,
  type WalletKind,
  type WalletLevel,
} from "@/lib/wallets/levels";

interface Row {
  kind: WalletKind;
  balance: number;
  cycle_base: number;
}

interface Alert {
  kind: WalletKind;
  level: Exclude<WalletLevel, 0>;
  balance: number;
  base: number;
}

const NAME: Record<WalletKind, string> = { ai: "AI wallet", message: "Message wallet" };

function message(a: Alert): string {
  if (a.level === 100) {
    return a.kind === "ai"
      ? "Your AI wallet is empty. Metawox AI replies have stopped."
      : "Your message wallet is empty. Template messages have stopped.";
  }
  return `${NAME[a.kind]} is ${a.level}% used. Recharge early so it does not stop.`;
}

const DISMISS_KEY = "metawox:wallet-alert-dismissed";

/**
 * Warns the whole team when a wallet is 70% used or more, with the same
 * coloured bar as Settings > Wallets. An empty wallet cannot be
 * dismissed; lower levels can be hidden until the next level.
 */
export function WalletAlertBanner() {
  const [alert, setAlert] = useState<Alert | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const [{ data: rows }, { data: ai }] = await Promise.all([
        supabase.from("wallets").select("kind, balance, cycle_base"),
        supabase.from("ai_configs").select("provider, is_active").maybeSingle(),
      ]);
      if (cancelled || !rows) return;
      const usesMetawoxAi = ai?.provider === "metawox" && ai?.is_active;
      const alerts: Alert[] = [];
      for (const r of rows as Row[]) {
        const balance = Number(r.balance);
        const base = Number(r.cycle_base);
        // Only wallets in use: AI when Metawox AI is on, messages once recharged.
        if (r.kind === "ai" && !usesMetawoxAi) continue;
        if (r.kind === "message" && base <= 0) continue;
        const level = walletLevel(balance, base);
        if (level === 0) continue;
        alerts.push({ kind: r.kind, level, balance, base });
      }
      alerts.sort((a, b) => b.level - a.level);
      const top = alerts[0];
      if (!top) return setAlert(null);
      let dismissed: string | null = null;
      try {
        dismissed = window.sessionStorage.getItem(DISMISS_KEY);
      } catch {
        dismissed = null;
      }
      if (top.level !== 100 && dismissed === `${top.kind}:${top.level}`) return setAlert(null);
      setAlert(top);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!alert) return null;
  const style = LEVEL_STYLE[alert.level];

  return (
    <div
      role="status"
      className="mb-4 flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center"
    >
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium", style.text)}>{message(alert)}</p>
        <UsageBar balance={alert.balance} base={alert.base} showLabel={false} className="mt-2 max-w-md" />
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/settings?tab=wallets"
          className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-[var(--primary-hover)]"
        >
          Recharge
        </Link>
        {alert.level !== 100 && (
          <button
            type="button"
            aria-label="Hide until the next level"
            onClick={() => {
              try {
                window.sessionStorage.setItem(DISMISS_KEY, `${alert.kind}:${alert.level}`);
              } catch {
                /* storage unavailable */
              }
              setAlert(null);
            }}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
