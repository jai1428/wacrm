"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

/** Tells every member that the owner scheduled the workspace for deletion (roadmap #38). */
export function DeletionBanner() {
  const t = useTranslations("Privacy.banner");
  const format = useFormatter();
  const [when, setWhen] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void createClient()
      .rpc("my_security_policy")
      .then(({ data }) => {
        if (cancelled || !data) return;
        const p = data as { deletion_scheduled_for?: string | null; role?: string };
        setWhen(p.deletion_scheduled_for ?? null);
        setIsOwner(p.role === "owner");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!when) return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">{t("text", { date: format.dateTime(new Date(when), { dateStyle: "long" }) })}</span>
      {isOwner && (
        <Link href="/settings?tab=privacy" className="font-medium underline underline-offset-4">
          {t("cancel")}
        </Link>
      )}
    </div>
  );
}
