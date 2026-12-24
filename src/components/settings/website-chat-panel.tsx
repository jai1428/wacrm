'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bot, Check, Copy, Loader2, MessageSquareText, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { embedSnippet, normalizeDomain, type WebChatLine, type WebChatSettings } from '@/lib/webchat/core';

type Editable = Omit<WebChatSettings, 'account_id' | 'public_id'>;

const DEFAULTS: Editable = {
  enabled: false,
  use_ai: true,
  title: 'Chat with us',
  greeting: 'Hi! How can we help you today?',
  color: '#1f9d55',
  position: 'right',
  whatsapp_phone: null,
  ask_details: 'handover',
  allowed_domains: [],
  max_ai_replies: 15,
};

interface SessionRow {
  id: string;
  page_url: string | null;
  messages: WebChatLine[];
  message_count: number;
  status: 'open' | 'handover' | 'lead';
  visitor_name: string | null;
  contact_id: string | null;
  updated_at: string;
}

const STATUS: Record<SessionRow['status'], { label: string; className: string }> = {
  open: { label: 'Answered by AI', className: 'bg-muted text-muted-foreground' },
  handover: { label: 'Wanted the team', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  lead: { label: 'Left their number', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
};

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Website chat agent settings, embed code and recent chats (roadmap #36). */
export function WebsiteChatPanel() {
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const [publicId, setPublicId] = useState<string | null>(null);
  const [form, setForm] = useState<Editable | null>(null);
  const [domainsText, setDomainsText] = useState('');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    const db = createClient();
    const [{ data: s }, { data: rows }] = await Promise.all([
      db
        .from('web_chat_settings')
        .select('public_id, enabled, use_ai, title, greeting, color, position, whatsapp_phone, ask_details, allowed_domains, max_ai_replies')
        .eq('account_id', accountId)
        .maybeSingle(),
      db
        .from('web_chat_sessions')
        .select('id, page_url, messages, message_count, status, visitor_name, contact_id, updated_at')
        .eq('account_id', accountId)
        .gt('message_count', 0)
        .order('updated_at', { ascending: false })
        .limit(20),
    ]);
    const row = s as (Editable & { public_id: string }) | null;
    setPublicId(row?.public_id ?? null);
    const { public_id: _ignored, ...rest } = row ?? { public_id: '', ...DEFAULTS };
    void _ignored;
    setForm({ ...DEFAULTS, ...rest });
    setDomainsText((rest.allowed_domains ?? []).join(', '));
    setSessions((rows ?? []) as SessionRow[]);
  }, [accountId]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  if (!form) return <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>;
  const set = (patch: Partial<Editable>) => setForm({ ...form, ...patch });

  async function save() {
    if (!accountId || !form) return;
    const domains: string[] = [];
    for (const part of domainsText.split(/[\s,]+/).filter(Boolean)) {
      const d = normalizeDomain(part);
      if (!d) {
        toast.error(`"${part}" isn't a website address. Use something like example.com.`);
        return;
      }
      if (!domains.includes(d)) domains.push(d);
    }
    const phone = (form.whatsapp_phone ?? '').replace(/\D/g, '');
    if (phone && !/^[0-9]{10,15}$/.test(phone)) {
      toast.error('Enter the WhatsApp number with country code, for example 919876543210.');
      return;
    }
    if (!form.title.trim() || !form.greeting.trim()) {
      toast.error('Add a title and a greeting.');
      return;
    }
    setSaving(true);
    const row = {
      account_id: accountId,
      ...form,
      title: form.title.trim().slice(0, 60),
      greeting: form.greeting.trim().slice(0, 300),
      whatsapp_phone: phone || null,
      allowed_domains: domains,
      updated_at: new Date().toISOString(),
    };
    const db = createClient();
    const { error } = publicId
      ? await db.from('web_chat_settings').update(row).eq('account_id', accountId)
      : await db.from('web_chat_settings').insert(row);
    setSaving(false);
    if (error) toast.error("Couldn't save. Please try again.");
    else {
      toast.success(form.enabled ? 'Saved. The chat shows on sites that have the code.' : 'Saved.');
      load();
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://metawox.com';
  const snippet = publicId ? embedSnippet(origin, publicId) : '';

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bot className="size-4 text-primary" aria-hidden />
            Website chat agent
          </CardTitle>
          <CardDescription>
            A chat box for your website. Your AI agent answers from your knowledge base, and when someone needs a person, the chat collects their
            WhatsApp number and hands them to your team.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {!isAdmin && <p className="text-sm text-muted-foreground">Only owners and admins can change the website chat.</p>}
          <fieldset disabled={!isAdmin} className="space-y-5">
            <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium text-foreground">Show the chat on my website</p>
                <p className="text-xs text-muted-foreground">Turn off to hide it everywhere without removing the code.</p>
              </div>
              <Switch checked={form.enabled} onCheckedChange={(v) => set({ enabled: v })} aria-label="Show the chat on my website" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wc-title">Title</Label>
                <Input id="wc-title" value={form.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wc-color">Colour</Label>
                  <div className="flex items-center gap-2">
                    <input
                      id="wc-color"
                      type="color"
                      value={form.color}
                      onChange={(e) => set({ color: e.target.value })}
                      className="h-9 w-12 cursor-pointer rounded-md border border-input bg-background"
                    />
                    <Input value={form.color} maxLength={7} aria-label="Colour code" onChange={(e) => set({ color: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wc-pos">Corner</Label>
                  <select id="wc-pos" className={selectCls} value={form.position} onChange={(e) => set({ position: e.target.value as Editable['position'] })}>
                    <option value="right">Right</option>
                    <option value="left">Left</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wc-greet">Greeting</Label>
                <Textarea id="wc-greet" rows={2} value={form.greeting} maxLength={300} onChange={(e) => set({ greeting: e.target.value })} />
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-foreground">AI answers</p>
                  <p className="text-xs text-muted-foreground">
                    Uses the setup and knowledge in <Link href="/agents" className="text-primary hover:underline">AI Agents</Link>. Charged like WhatsApp AI
                    replies. Off: the chat only collects numbers for your team.
                  </p>
                </div>
                <Switch checked={form.use_ai} onCheckedChange={(v) => set({ use_ai: v })} aria-label="AI answers" />
              </div>
              {form.use_ai && (
                <div className="space-y-1.5 sm:max-w-xs">
                  <Label htmlFor="wc-max">AI replies per chat, at most</Label>
                  <Input
                    id="wc-max"
                    type="number"
                    min={1}
                    max={50}
                    value={form.max_ai_replies}
                    onChange={(e) => set({ max_ai_replies: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
                  />
                </div>
              )}
            </div>

            <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wc-ask">Ask for name and WhatsApp number</Label>
                <select id="wc-ask" className={selectCls} value={form.ask_details} onChange={(e) => set({ ask_details: e.target.value as Editable['ask_details'] })}>
                  <option value="handover">When they need a person</option>
                  <option value="start">At the start of the chat</option>
                  <option value="never">Never (offer WhatsApp only)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wc-wa">Your WhatsApp number for &quot;Continue on WhatsApp&quot;</Label>
                <Input
                  id="wc-wa"
                  inputMode="numeric"
                  placeholder="919876543210"
                  value={form.whatsapp_phone ?? ''}
                  onChange={(e) => set({ whatsapp_phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wc-domains">Only on these websites (optional, comma separated)</Label>
                <Input id="wc-domains" placeholder="example.com, shop.example.com" value={domainsText} onChange={(e) => setDomainsText(e.target.value)} />
                <p className="text-xs text-muted-foreground">Leave empty to allow any site. A domain also covers its subdomains.</p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button onClick={save} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
                Save
              </Button>
            </div>
          </fieldset>

          {snippet && (
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-sm font-medium text-foreground">Code for your website</p>
              <p className="text-xs text-muted-foreground">
                Paste it just before &lt;/body&gt; on every page, or in your site builder&apos;s custom code. Use it instead of the WhatsApp button code above,
                not both.
              </p>
              <div className="flex gap-2">
                <Input readOnly value={snippet} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Website chat code" />
                <Button
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(snippet).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    });
                  }}
                >
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? 'Copied' : 'Copy code'}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquareText className="size-4 text-primary" aria-hidden />
            Recent website chats
          </CardTitle>
          <CardDescription>The last 20. Visitors who leave their number become contacts with the chat saved as a note. Chats are kept for 90 days.</CardDescription>
        </CardHeader>
        <CardContent>
          {sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No chats yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {sessions.map((s) => {
                const st = STATUS[s.status];
                const firstQuestion = s.messages.find((m) => m.role === 'visitor')?.text ?? '';
                return (
                  <li key={s.id} className="py-2.5">
                    <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setOpenId(openId === s.id ? null : s.id)} aria-expanded={openId === s.id}>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs', st.className)}>{st.label}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                        {s.visitor_name ? `${s.visitor_name}: ` : ''}
                        {firstQuestion}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {new Date(s.updated_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </button>
                    {openId === s.id && (
                      <div className="mt-2 space-y-2 rounded-md bg-muted p-3">
                        {s.page_url && <p className="truncate text-xs text-muted-foreground">On {s.page_url}</p>}
                        {s.messages.map((m, i) => (
                          <p key={i} className={cn('text-sm', m.role === 'visitor' ? 'text-foreground' : 'text-muted-foreground')}>
                            <span className="font-medium">{m.role === 'visitor' ? 'Visitor' : m.role === 'ai' ? 'Chat' : 'Note'}:</span> {m.text}
                          </p>
                        ))}
                        {s.contact_id && (
                          <p className="text-sm text-foreground">
                            Saved as a contact with this chat as a note.{' '}
                            <Link href="/contacts" className="text-primary hover:underline">
                              Open Contacts
                            </Link>
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
