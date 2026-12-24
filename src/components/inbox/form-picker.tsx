"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { createClient } from "@/lib/supabase/client";

interface PublishedForm {
  id: string;
  name: string;
  message_body: string;
}

/** Pick a published WhatsApp form and send it in this chat (roadmap #24). */
export function FormPicker({
  open,
  onOpenChange,
  conversationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: string;
}) {
  const { accountId } = useAuth();
  const [forms, setForms] = useState<PublishedForm[] | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const t = useTranslations("FormPicker");

  useEffect(() => {
    if (!open || !accountId) return;
    createClient()
      .from("wa_forms")
      .select("id, name, message_body")
      .eq("account_id", accountId)
      .eq("status", "published")
      .eq("archived", false)
      .order("name")
      .then(({ data }) => setForms((data ?? []) as PublishedForm[]));
  }, [open, accountId]);

  async function send(formId: string) {
    setSending(formId);
    try {
      const res = await fetch("/api/forms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formId, conversationId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? t("sendFailed"));
        return;
      }
      toast.success(t("sent"));
      onOpenChange(false);
    } finally {
      setSending(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        {!forms ? (
          <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" aria-label={t("loading")} />
        ) : forms.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {t.rich("none", {
              link: (c) => (
                <Link href="/forms" className="text-primary hover:underline">
                  {c}
                </Link>
              ),
            })}
          </p>
        ) : (
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {forms.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => send(f.id)}
                  disabled={sending !== null}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted disabled:opacity-60"
                >
                  {sending === f.id ? (
                    <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" aria-hidden />
                  ) : (
                    <ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{f.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{f.message_body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
