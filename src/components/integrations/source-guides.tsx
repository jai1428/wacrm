'use client';

import { useState } from 'react';
import { CalendarClock, Check, Copy, FileSpreadsheet, Loader2, Megaphone } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { sheetsScript } from '@/lib/integrations/sheets-script';

/** Step-by-step setups for common lead sources (roadmap #28). */
export function SourceGuides({ url, hookId, onConnected }: { url: string; hookId: string; onConnected: () => void }) {
  const [sheetName, setSheetName] = useState('');
  const [copied, setCopied] = useState(false);
  const [access, setAccess] = useState('');
  const [connecting, setConnecting] = useState(false);

  async function connectCalendly() {
    setConnecting(true);
    try {
      const res = await fetch(`/api/connections/${hookId}/calendly`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; alreadyConnected?: boolean };
      if (!res.ok) {
        toast.error(body.error ?? "Couldn't connect Calendly.");
        return;
      }
      setAccess('');
      toast.success(body.alreadyConnected ? 'Calendly was already connected to this webhook.' : 'Calendly connected. New bookings will arrive here.');
      onConnected();
    } finally {
      setConnecting(false);
    }
  }

  function copyScript() {
    navigator.clipboard.writeText(sheetsScript(url, sheetName.trim())).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Connect a source</CardTitle>
        <CardDescription>Ready-made setups. Any other tool can post to the URL above.</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="sheets">
          <TabsList>
            <TabsTrigger value="sheets">
              <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden /> Google Sheets
            </TabsTrigger>
            <TabsTrigger value="facebook">
              <Megaphone className="mr-1.5 h-4 w-4" aria-hidden /> Facebook Lead Ads
            </TabsTrigger>
            <TabsTrigger value="calendly">
              <CalendarClock className="mr-1.5 h-4 w-4" aria-hidden /> Calendly
            </TabsTrigger>
          </TabsList>

          <TabsContent value="sheets" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              Sends every new row to Metawox within a minute, including Google Forms responses. No app to install. The first row must be
              the column names.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1 space-y-1.5">
                <Label htmlFor="sheet-name">Sheet (tab) name, if not the first one</Label>
                <Input id="sheet-name" value={sheetName} placeholder="Form responses 1" onChange={(e) => setSheetName(e.target.value)} />
              </div>
              <Button onClick={copyScript}>
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? 'Copied' : 'Copy the script'}
              </Button>
            </div>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>Open your sheet, then Extensions → Apps Script.</li>
              <li>Delete what&apos;s there, paste the script, and click Save.</li>
              <li>Choose &quot;setup&quot; in the function list at the top and click Run. Allow access when Google asks (once).</li>
              <li>Add a test row. In a minute it appears below under Send a test, then match the fields in step 3.</li>
            </ol>
            <p className="text-xs text-muted-foreground">Rows already in the sheet are skipped. To stop, delete the trigger in Apps Script (clock icon) or turn this webhook off.</p>
          </TabsContent>

          <TabsContent value="facebook" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              Get every Facebook or Instagram lead form submission into Metawox and greet the lead on WhatsApp within seconds.
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>In Pabbly Connect, Zapier or Make, create a workflow with the trigger &quot;Facebook Lead Ads → New lead&quot; and connect your Page and form.</li>
              <li>Add the action that sends a web request: Pabbly &quot;API by Pabbly&quot;, Zapier &quot;Webhooks by Zapier → POST&quot; or Make &quot;HTTP → Make a request&quot;.</li>
              <li>Paste the URL above, method POST, body JSON, and add the lead&apos;s fields (name, phone number, email, any questions).</li>
              <li>Test the workflow once, then match the fields in step 3 and turn on the WhatsApp template to greet new leads.</li>
            </ol>
            <p className="text-xs text-muted-foreground">
              Tip: ask for the phone number in your lead form and keep &quot;WhatsApp number&quot; as the question, so leads expect your message.
            </p>
          </TabsContent>
          <TabsContent value="calendly" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              New and cancelled Calendly bookings arrive here, with the fields already matched. Then add WhatsApp reminders under &quot;These are bookings&quot;. Needs a paid Calendly plan (Standard or above).
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
              <li>In Calendly, open Integrations → API and webhooks, and create a personal access token.</li>
              <li>Paste it below and click Connect. Metawox uses it once to register this webhook and doesn&apos;t keep it.</li>
              <li>So you get the customer&apos;s WhatsApp number, turn on text reminders in your event type, or add a required question &quot;WhatsApp number&quot; and choose its answer as the phone field.</li>
            </ol>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1 space-y-1.5">
                <Label htmlFor="calendly-access">Calendly personal access token</Label>
                <Input
                  id="calendly-access"
                  type="password"
                  autoComplete="off"
                  value={access}
                  onChange={(e) => setAccess(e.target.value)}
                />
              </div>
              <Button onClick={connectCalendly} disabled={connecting || access.trim().length < 20}>
                {connecting && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Connect Calendly
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">On the free Calendly plan, use Pabbly or Zapier: trigger &quot;Calendly → Invitee created&quot; and post it to the URL above.</p>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
