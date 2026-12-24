"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: "all" | "paying" | "trial";
}

const STORAGE_KEY = "metawox:dismissed-announcements";

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Shows the newest active announcement from the Metawox team above
 * every page. Row-level security only returns announcements that are
 * live right now; the audience is matched against the workspace's
 * subscription status here. Dismissals are remembered per browser.
 */
export function AnnouncementBanner() {
  const t = useTranslations("Announcement");
  const [item, setItem] = useState<Announcement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const [{ data: rows }, { data: sub }] = await Promise.all([
        supabase
          .from("announcements")
          .select("id, title, body, audience")
          .order("starts_at", { ascending: false })
          .limit(5),
        supabase.from("subscriptions").select("status").maybeSingle(),
      ]);
      if (cancelled || !rows) return;
      const status = sub?.status as string | undefined;
      const dismissed = new Set(readDismissed());
      const match = (rows as Announcement[]).find((a) => {
        if (dismissed.has(a.id)) return false;
        if (a.audience === "paying") return status === "active" || status === "past_due";
        if (a.audience === "trial") return status === "trialing";
        return true;
      });
      setItem(match ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!item) return null;

  return (
    <div
      role="status"
      className="mb-4 flex items-start gap-3 rounded-[10px] border border-primary/30 bg-primary/5 px-4 py-3 text-sm"
    >
      <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{item.title}</p>
        <p className="mt-0.5 whitespace-pre-line text-muted-foreground">{item.body}</p>
      </div>
      <button
        type="button"
        aria-label={t("dismiss")}
        onClick={() => {
          try {
            const next = [...readDismissed(), item.id].slice(-50);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Storage unavailable: dismiss for this page view only.
          }
          setItem(null);
        }}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
