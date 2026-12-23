"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, MessageCircleReply } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { isReopenEligible } from "@/lib/inbox/reopen-template";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { MessageTemplate } from "@/types";

/**
 * Picks the approved template the inbox sends with one click to reopen
 * a chat after WhatsApp's 24-hour reply window has closed.
 */
export function ReopenTemplateCard() {
  const { accountId, canEditSettings } = useAuth();
  const [templates, setTemplates] = useState<MessageTemplate[] | null>(null);
  const [saved, setSaved] = useState("");
  const [choice, setChoice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    Promise.all([
      db
        .from("message_templates")
        .select("id, name, language, category, status, header_type, header_content, body_text, buttons")
        .eq("account_id", accountId)
        .order("name"),
      db.from("accounts").select("reopen_template_name, reopen_template_language").eq("id", accountId).maybeSingle(),
    ]).then(([t, a]) => {
      if (cancelled) return;
      setTemplates((t.data ?? []) as MessageTemplate[]);
      const key = a.data?.reopen_template_name ? `${a.data.reopen_template_name}|${a.data.reopen_template_language ?? ""}` : "";
      setSaved(key);
      setChoice(key);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const eligible = useMemo(() => (templates ?? []).filter(isReopenEligible), [templates]);

  async function save() {
    if (!accountId) return;
    setSaving(true);
    const [name, language] = choice ? choice.split("|") : [null, null];
    const { error } = await createClient()
      .from("accounts")
      .update({ reopen_template_name: name, reopen_template_language: language || null })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error("Couldn't save the reopen template.");
      return;
    }
    setSaved(choice);
    toast.success(choice ? "Reopen template saved" : "Reopen button turned off");
  }

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <MessageCircleReply className="size-4 text-primary" />
          Reopen chats after 24 hours
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          WhatsApp only allows free replies for 24 hours after the customer&apos;s last message. After that, the chat
          shows a Reopen chat button that sends this template with the customer&apos;s first name. Once they reply, you
          can chat freely again.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {templates === null ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : eligible.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No approved template fits yet. It needs Meta approval, no image or video header, and at most one variable
            (the name). Add &quot;Reopen chat&quot; from the{" "}
            <Link href="/settings?tab=templates" className="text-primary underline">
              template library
            </Link>{" "}
            and submit it to Meta.
          </p>
        ) : (
          <label className="grid gap-2 sm:max-w-md">
            <span className="text-sm text-muted-foreground">Template</span>
            <select
              value={choice}
              disabled={!canEditSettings}
              onChange={(e) => setChoice(e.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60"
            >
              <option value="">None (no Reopen chat button)</option>
              {eligible.map((t) => (
                <option key={t.id} value={`${t.name}|${t.language ?? ""}`}>
                  {t.name} ({t.language}, {t.category})
                </option>
              ))}
            </select>
            {choice && (
              <span className="text-xs text-muted-foreground">
                {eligible.find((t) => `${t.name}|${t.language ?? ""}` === choice)?.body_text}
              </span>
            )}
          </label>
        )}
        {canEditSettings && eligible.length > 0 && (
          <Button onClick={save} disabled={saving || choice === saved}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
