'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Copy, Loader2, Plus, RefreshCw, Save, Trash2, Webhook, X } from 'lucide-react';
import { toast } from 'sonner';

import { useFieldDefs } from '@/components/custom-fields/use-field-defs';
import { BookingSettings } from '@/components/integrations/booking-settings';
import { ShippingSettings } from '@/components/integrations/shipping-settings';
import { StoreSettings } from '@/components/integrations/store-settings';
import { SourceGuides } from '@/components/integrations/source-guides';
import { missingParams, PathSelect, TemplateChoiceEditor, toChoice, type TemplateRow } from '@/components/integrations/template-choice';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import {
  asMapping,
  flattenPayload,
  guessMapping,
  resolveRequest,
  formatBookingTime,
  resolveBooking,
  type HookMapping,
} from '@/lib/integrations/inbound';
import { asShipping, GENERIC_SHIPPING, resolveShipment, SHIP_STAGES, SHIPROCKET_PRESET } from '@/lib/integrations/shipping';
import { asStore, newStoreConfig, STORE_EVENTS } from '@/lib/integrations/store';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Hook {
  id: string;
  name: string;
  path_id: string;
  enabled: boolean;
  mapping: unknown;
  sample_payload: unknown;
  sample_at: string | null;
  listening_until: string | null;
  received_count: number;
  last_received_at: string | null;
  last_error: string | null;
}

interface BookingRow {
  id: string;
  title: string | null;
  start_at: string;
  time_zone: string;
  status: 'booked' | 'canceled';
  contacts: { name: string | null; phone: string } | null;
  booking_reminders: { status: string; minutes_before: number }[];
}

interface ShipmentListRow {
  id: string;
  awb: string | null;
  order_ref: string | null;
  status: string | null;
  stages_sent: string[];
  last_event_at: string;
  contacts: { name: string | null; phone: string } | null;
}

interface StoreOrderRow {
  id: string;
  order_number: string | null;
  external_id: string;
  status: string;
  total: string | null;
  events_sent: string[];
  updated_at: string;
  contacts: { name: string | null; phone: string } | null;
}

interface StoreCartRow {
  id: string;
  status: 'open' | 'sent' | 'recovered' | 'skipped' | 'failed';
  total: string | null;
  sent_at: string | null;
  created_at: string;
  last_error: string | null;
  contacts: { name: string | null; phone: string } | null;
}

const CART_STATUS: Record<StoreCartRow['status'], string> = {
  open: 'Waiting',
  sent: 'Reminder sent',
  recovered: 'Ordered',
  skipped: 'No reminder',
  failed: 'Not sent',
};

interface HookEvent {
  id: string;
  status: 'sample' | 'ok' | 'partial' | 'error' | 'off';
  message: string | null;
  payload: unknown;
  contact_id: string | null;
  received_at: string;
}


const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

const EVENT_STYLE: Record<HookEvent['status'], { label: string; className: string }> = {
  ok: { label: 'Done', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  partial: { label: 'Partly done', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  error: { label: 'Problem', className: 'bg-red-500/10 text-red-700 dark:text-red-400' },
  sample: { label: 'Sample', className: 'bg-sky-500/10 text-sky-700 dark:text-sky-400' },
  off: { label: 'Turned off', className: 'bg-muted text-muted-foreground' },
};


export default function HookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { accountId } = useAuth();
  const isAdmin = useCan('edit-settings');
  const fieldDefs = useFieldDefs('contact', { all: true });
  const [hook, setHook] = useState<Hook | null | undefined>(undefined);
  const [events, setEvents] = useState<HookEvent[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [shipments, setShipments] = useState<ShipmentListRow[]>([]);
  const [shiprocketEmail, setShiprocketEmail] = useState<string | null>(null);
  const [orders, setOrders] = useState<StoreOrderRow[]>([]);
  const [carts, setCarts] = useState<StoreCartRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [mapping, setMapping] = useState<HookMapping | null>(null);
  const [name, setName] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openEvent, setOpenEvent] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    const db = createClient();
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [{ data: h }, { data: ev }, { data: bk }, { data: sh }, { data: sr }, { data: so }, { data: sc }] = await Promise.all([
      db
        .from('inbound_hooks')
        .select('id, name, path_id, enabled, mapping, sample_payload, sample_at, listening_until, received_count, last_received_at, last_error')
        .eq('id', id)
        .eq('account_id', accountId)
        .maybeSingle(),
      db.from('inbound_hook_events').select('id, status, message, payload, contact_id, received_at').eq('hook_id', id).order('received_at', { ascending: false }).limit(20),
      db
        .from('bookings')
        .select('id, title, start_at, time_zone, status, contacts(name, phone), booking_reminders(status, minutes_before)')
        .eq('hook_id', id)
        .gte('start_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        .order('start_at')
        .limit(10),
      db
        .from('shipments')
        .select('id, awb, order_ref, status, stages_sent, last_event_at, contacts(name, phone)')
        .eq('hook_id', id)
        .order('last_event_at', { ascending: false })
        .limit(10),
      db.from('shiprocket_accounts').select('api_email').eq('account_id', accountId).maybeSingle(),
      db
        .from('store_orders')
        .select('id, order_number, external_id, status, total, events_sent, updated_at, contacts(name, phone)')
        .eq('hook_id', id)
        .order('updated_at', { ascending: false })
        .limit(10),
      db
        .from('store_carts')
        .select('id, status, total, sent_at, created_at, last_error, contacts(name, phone)')
        .eq('hook_id', id)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);
    const row = (h as Hook | null) ?? null;
    setHook(row);
    setListening(!!row?.listening_until && new Date(row.listening_until).getTime() > Date.now());
    setEvents((ev ?? []) as HookEvent[]);
    setBookings((bk ?? []) as unknown as BookingRow[]);
    setShipments((sh ?? []) as unknown as ShipmentListRow[]);
    setShiprocketEmail((sr as { api_email?: string } | null)?.api_email ?? null);
    setOrders((so ?? []) as unknown as StoreOrderRow[]);
    setCarts((sc ?? []) as unknown as StoreCartRow[]);
    return (h as Hook | null) ?? null;
  }, [accountId, id]);

  // First load sets the editable copy.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const h = await load();
      if (cancelled || !h) return;
      const m = asMapping(h.mapping);
      setMapping(m.phone || !h.sample_payload ? m : { ...m, ...guessMapping(h.sample_payload) });
      setName(h.name);
      setTagsText(m.tag_names.join(', '));
    })();
    createClient()
      .from('message_templates')
      .select('id, name, language, body_text')
      .eq('status', 'Approved')
      .order('name')
      .then(({ data }) => setTemplates((data ?? []) as TemplateRow[]));
    return () => {
      cancelled = true;
    };
  }, [load]);

  // Store connections read the standard order format, so they need no sample.
  const savedStore = !!hook && !!asStore(asMapping(hook.mapping).store);
  const waitingForSample = !!hook && !savedStore && (!hook.sample_payload || listening);

  // While waiting for a sample, check every few seconds.
  useEffect(() => {
    if (!waitingForSample) return;
    const t = setInterval(async () => {
      const h = await load();
      if (h?.sample_payload && !(h.listening_until && new Date(h.listening_until).getTime() > Date.now())) {
        setMapping((m) => {
          const base = m ?? asMapping(h.mapping);
          const guess = guessMapping(h.sample_payload);
          return { ...base, phone: base.phone ?? guess.phone, name: base.name ?? guess.name, email: base.email ?? guess.email };
        });
        toast.success('Sample received. Check the fields below.');
      }
    }, 3000);
    return () => clearInterval(t);
  }, [waitingForSample, load]);

  const paths = flattenPayload(hook?.sample_payload ?? {});
  const shipCfg = asShipping(mapping?.shipping);
  const storeCfg = asStore(mapping?.store);
  const previewShip = shipCfg && hook?.sample_payload ? resolveShipment(hook.sample_payload, shipCfg) : null;
  const previewBooking = mapping?.booking && hook?.sample_payload ? resolveBooking(hook.sample_payload, mapping.booking, 'sample') : null;
  const bookingCtx =
    previewBooking && !previewBooking.problem && mapping?.booking
      ? { time: formatBookingTime(previewBooking.startAt, mapping.booking.time_zone), title: previewBooking.title, link: previewBooking.link }
      : undefined;
  const preview = mapping && hook?.sample_payload ? resolveRequest(hook.sample_payload, mapping, bookingCtx) : null;
  const url = hook ? `${typeof window !== 'undefined' ? window.location.origin : 'https://metawox.com'}/api/hooks/${hook.path_id}` : '';

  if (!isAdmin) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Only owners and admins can manage webhooks.</p>;
  }
  if (hook === undefined || (hook && !mapping)) return <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>;
  if (hook === null || !mapping) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-muted-foreground">This webhook doesn&apos;t exist or was deleted.</p>
        <Link href="/connections" className="mt-2 inline-block text-sm text-primary hover:underline">
          Back to Integrations
        </Link>
      </div>
    );
  }

  const setM = (patch: Partial<HookMapping>) => setMapping({ ...mapping, ...patch });

  async function save() {
    if (!hook || !mapping) return;
    if (mapping.template && missingParams(mapping.template, templates) > 0) {
      toast.error('Fill in every variable of the welcome template.');
      return;
    }
    if (storeCfg && storeCfg.events.some((e) => e.template && missingParams(e.template, templates) > 0)) {
      toast.error('Fill in every variable of the store messages.');
      return;
    }
    if (shipCfg) {
      if (!shipCfg.status_path) {
        toast.error('Choose which field holds the shipment status.');
        return;
      }
      if (shipCfg.stages.some((st) => st.template && missingParams(st.template, templates) > 0)) {
        toast.error('Fill in every variable of the shipping templates.');
        return;
      }
    }
    if (mapping.booking) {
      if (!mapping.booking.start_path) {
        toast.error('Choose which field holds the booking date and time.');
        return;
      }
      if (mapping.booking.reminders.some((r) => missingParams(r.template, templates) > 0)) {
        toast.error('Fill in every variable of the reminder templates.');
        return;
      }
    }
    setSaving(true);
    const tag_names = tagsText.split(',').map((t) => t.trim()).filter(Boolean);
    const { error } = await createClient()
      .from('inbound_hooks')
      .update({ name: name.trim() || 'Webhook', mapping: { ...mapping, tag_names } })
      .eq('id', hook.id);
    setSaving(false);
    if (error) toast.error("Couldn't save. Please try again.");
    else {
      toast.success(mapping.phone ? 'Saved. New requests will be processed with these settings.' : 'Saved.');
      load();
    }
  }

  async function setEnabled(v: boolean) {
    if (!hook) return;
    setHook({ ...hook, enabled: v });
    const { error } = await createClient().from('inbound_hooks').update({ enabled: v }).eq('id', hook.id);
    if (error) {
      toast.error("Couldn't change it.");
      load();
    }
  }

  async function captureNew() {
    if (!hook) return;
    const until = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const { error } = await createClient().from('inbound_hooks').update({ listening_until: until }).eq('id', hook.id);
    if (error) toast.error("Couldn't start listening.");
    else {
      toast.success('Listening for 15 minutes. The next request is kept as a sample and not processed.');
      load();
    }
  }

  async function regenerate() {
    if (!hook || !window.confirm('Make a new URL? The current one stops working straight away, so you must update it in your other tools.')) return;
    const { error } = await createClient().rpc('new_inbound_hook_url', { p_hook_id: hook.id });
    if (error) toast.error("Couldn't make a new URL.");
    else {
      toast.success('New URL ready. Update it in your other tools.');
      load();
    }
  }

  async function remove() {
    if (!hook || !window.confirm('Delete this webhook? Tools still sending to it will get an error. Contacts it created stay.')) return;
    const { error } = await createClient().from('inbound_hooks').delete().eq('id', hook.id);
    if (error) toast.error("Couldn't delete it.");
    else router.push('/connections');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/connections" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> Integrations
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <Webhook className="h-6 w-6 text-primary" aria-hidden />
            {hook.name}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            {hook.enabled ? 'On' : 'Off'}
            <Switch checked={hook.enabled} onCheckedChange={setEnabled} aria-label="Webhook on" />
          </label>
          <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-red-600" onClick={remove}>
            <Trash2 className="size-3.5" aria-hidden />
            Delete
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">1. Your webhook URL</CardTitle>
          <CardDescription>Paste it into your tool as a POST request with JSON. Keep it private: anyone with it can add contacts.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input readOnly value={url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Webhook URL" />
            <Button
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(url).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <button type="button" onClick={regenerate} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <RefreshCw className="size-3" aria-hidden /> Make a new URL
          </button>
        </CardContent>
      </Card>

      <SourceGuides
        url={url}
        hookId={hook.id}
        onConnected={() => window.location.reload()}
        shiprocketEmail={shiprocketEmail}
        onApplyStore={(platform) => {
          setM({ store: newStoreConfig(platform), shipping: undefined, booking: undefined, template: null });
          toast.success(`${platform === 'shopify' ? 'Shopify' : 'WooCommerce'} settings filled in. Pick a template for each message, then Save.`);
        }}
        onApplyShipping={(kind) => {
          setM({ shipping: structuredClone(kind === 'shiprocket' ? SHIPROCKET_PRESET : GENERIC_SHIPPING), booking: undefined, store: undefined });
          toast.success('Shipping settings filled in. Pick a template for each stage in step 3, then Save.');
        }}
      />

      {storeCfg ? (
        <StoreCard
          name={name}
          setName={setName}
          countryCode={mapping.country_code}
          setCountryCode={(v) => setM({ country_code: v })}
          tagsText={tagsText}
          setTagsText={setTagsText}
          value={storeCfg}
          paths={paths}
          templates={templates}
          onChange={(c) => setM({ store: c })}
          onStop={() => setM({ store: undefined })}
          saving={saving}
          onSave={save}
        />
      ) : (
        <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">2. Send a test</CardTitle>
          <CardDescription>Send one request from your tool so Metawox can see which fields it sends.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {waitingForSample ? (
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm text-foreground">
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
                Waiting for a request…
              </p>
              <p className="text-xs text-muted-foreground">To try it yourself, run this in a terminal:</p>
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-[11px] text-foreground">{`curl -X POST '${url}' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"name":"Asha Rao","phone":"9876543210","email":"asha@example.com","city":"Pune"}'`}</pre>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  Sample from {hook.sample_at ? new Date(hook.sample_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'earlier'} · {paths.length} fields
                </p>
                <Button variant="outline" size="sm" onClick={captureNew}>
                  <RefreshCw className="size-3.5" aria-hidden />
                  Capture a new sample
                </Button>
              </div>
              <div className="max-h-56 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-xs">
                  <tbody>
                    {paths.map((p) => (
                      <tr key={p.path} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">{p.path}</td>
                        <td className="px-3 py-1.5 text-foreground">{p.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className={cn(!hook.sample_payload && 'opacity-60')}>
        <CardHeader>
          <CardTitle className="text-base">3. Match the fields</CardTitle>
          <CardDescription>Requests are only processed once the phone field is chosen and saved.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="hook-name">Name (only your team sees this)</Label>
              <Input id="hook-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="map-phone">{mapping.shipping ? 'Phone number (if the updates have one)' : 'Phone number (required)'}</Label>
              <PathSelect id="map-phone" value={mapping.phone} paths={paths} onChange={(v) => setM({ phone: v })} placeholder="Choose a field" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="map-cc">Country code for 10-digit numbers</Label>
              <Input id="map-cc" value={mapping.country_code} maxLength={4} inputMode="numeric" onChange={(e) => setM({ country_code: e.target.value.replace(/\D/g, '') })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="map-name">Name</Label>
              <PathSelect id="map-name" value={mapping.name} paths={paths} onChange={(v) => setM({ name: v })} placeholder="Don't use" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="map-email">Email</Label>
              <PathSelect id="map-email" value={mapping.email} paths={paths} onChange={(v) => setM({ email: v })} placeholder="Don't use" />
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium text-foreground">Your fields</p>
            {mapping.fields.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <select
                  aria-label="Contact field"
                  className={selectCls}
                  value={f.field_id}
                  onChange={(e) => setM({ fields: mapping.fields.map((x, j) => (j === i ? { ...x, field_id: e.target.value } : x)) })}
                >
                  {(fieldDefs ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.field_name}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">from</span>
                <PathSelect id={`field-${i}`} value={f.path} paths={paths} onChange={(v) => setM({ fields: mapping.fields.map((x, j) => (j === i ? { ...x, path: v ?? '' } : x)) })} placeholder="Choose a field" />
                <Button variant="ghost" size="sm" className="size-8 shrink-0 p-0" aria-label="Remove" onClick={() => setM({ fields: mapping.fields.filter((_, j) => j !== i) })}>
                  <X className="size-3.5" />
                </Button>
              </div>
            ))}
            {fieldDefs && fieldDefs.length > 0 ? (
              <Button variant="outline" size="sm" onClick={() => setM({ fields: [...mapping.fields, { field_id: fieldDefs[0].id, path: '' }] })}>
                <Plus className="size-3.5" aria-hidden />
                Add a field
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                No custom fields yet. <Link href="/settings?tab=fields" className="text-primary hover:underline">Add some in Settings</Link>.
              </p>
            )}
          </div>

          <div className="space-y-1.5 border-t border-border pt-4">
            <Label htmlFor="map-tags">Add tags (comma separated)</Label>
            <Input id="map-tags" value={tagsText} placeholder="Website, Pune" onChange={(e) => setTagsText(e.target.value)} />
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">Send a WhatsApp template</p>
                <p className="text-xs text-muted-foreground">Greet every new lead straight away. Charged from the message wallet like any template.</p>
              </div>
              <Switch
                checked={!!mapping.template}
                onCheckedChange={(v) => {
                  const t = templates[0];
                  setM({ template: v && t ? toChoice(t) : null });
                  if (v && !t) toast.error('You have no approved templates yet. Create one in Templates.');
                }}
                aria-label="Send a template"
              />
            </div>
            {mapping.template && (
              <TemplateChoiceEditor
                idPrefix="welcome"
                value={mapping.template}
                templates={templates}
                paths={paths}
                bookingFields={!!mapping.booking}
                onChange={(t) => setM({ template: t })}
              />
            )}
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">These are bookings</p>
                <p className="text-xs text-muted-foreground">
                  For Calendly, Cal.com or a booking form: keep each booking and send WhatsApp reminders before it. Cancellations stop the reminders.
                </p>
              </div>
              <Switch
                checked={!!mapping.booking}
                onCheckedChange={(v) =>
                  setM({ booking: v ? { cancel_values: [], time_zone: 'Asia/Kolkata', reminders: [] } : undefined, shipping: v ? undefined : mapping.shipping })
                }
                aria-label="These are bookings"
              />
            </div>
            {mapping.booking && (
              <BookingSettings value={mapping.booking} paths={paths} templates={templates} onChange={(b) => setM({ booking: b })} />
            )}
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">These are shipping updates</p>
                <p className="text-xs text-muted-foreground">
                  For Shiprocket, Shipway or any courier tool: keep each shipment and message the customer once per stage (shipped, out for delivery, delivered).
                </p>
              </div>
              <Switch
                checked={!!shipCfg}
                onCheckedChange={(v) => setM({ shipping: v ? structuredClone(GENERIC_SHIPPING) : undefined, booking: v ? undefined : mapping.booking })}
                aria-label="These are shipping updates"
              />
            </div>
            {shipCfg && (
              <ShippingSettings value={shipCfg} paths={paths} templates={templates} shiprocketConnected={!!shiprocketEmail} onChange={(c) => setM({ shipping: c })} />
            )}
          </div>

          {previewShip && (
            <div className={cn('rounded-md p-3 text-sm', previewShip.problem ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300')}>
              {previewShip.problem ??
                `With this sample: shipment ${previewShip.awb || previewShip.order}, status "${previewShip.status}"${
                  previewShip.stage ? ` = ${SHIP_STAGES.find((x) => x.key === previewShip.stage)?.label}` : ' (no stage matches, so no message)'
                }${previewShip.link ? `, tracking ${previewShip.link}` : ''}.`}
            </div>
          )}
          {preview && !previewShip && (
            <div className={cn('rounded-md p-3 text-sm', preview.problem ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300')}>
              {preview.problem ? (
                preview.problem
              ) : (
                <>
                  With this sample: contact <strong>{preview.phone}</strong>
                  {preview.name && ` (${preview.name})`}
                  {preview.fields.length > 0 && `, ${preview.fields.length} field${preview.fields.length === 1 ? '' : 's'} filled`}
                  {previewBooking?.canceled && ', a cancellation (reminders for it stop)'}
                  {previewBooking && !previewBooking.canceled && previewBooking.problem && `. Booking: ${previewBooking.problem}`}
                  {bookingCtx && `, booking ${bookingCtx.time}${bookingCtx.title ? ` (${bookingCtx.title})` : ''}`}
                  {mapping.template && `, template "${mapping.template.name}" with ${preview.params.length ? preview.params.join(' · ') : 'no variables'}`}.
                </>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
              Save
            </Button>
          </div>
        </CardContent>
      </Card>
        </>
      )}

      {storeCfg && <StoreActivity orders={orders} carts={carts} showCarts={storeCfg.platform === 'shopify'} />}

      {shipCfg && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent shipments</CardTitle>
            <CardDescription>The last 10 updated by this webhook, and the messages sent for each.</CardDescription>
          </CardHeader>
          <CardContent>
            {shipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shipments yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {shipments.map((sh) => (
                  <li key={sh.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-foreground">
                        {sh.awb || sh.order_ref} · {sh.status}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{sh.contacts?.name || sh.contacts?.phone || 'No phone number yet'}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sh.stages_sent.length
                        ? `Sent: ${sh.stages_sent.map((k) => SHIP_STAGES.find((x) => x.key === k)?.label ?? k).join(', ')}`
                        : 'No messages sent'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {mapping.booking && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upcoming bookings</CardTitle>
            <CardDescription>The next 10 from this webhook, with their reminders.</CardDescription>
          </CardHeader>
          <CardContent>
            {bookings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming bookings yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {bookings.map((b) => {
                  const sent = b.booking_reminders.filter((r) => r.status === 'sent').length;
                  const pending = b.booking_reminders.filter((r) => r.status === 'pending').length;
                  const failed = b.booking_reminders.filter((r) => r.status === 'failed').length;
                  return (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className={cn('truncate text-foreground', b.status === 'canceled' && 'text-muted-foreground line-through')}>
                          {formatBookingTime(b.start_at, b.time_zone)}
                          {b.title ? ` · ${b.title}` : ''}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{b.contacts?.name || b.contacts?.phone || 'Contact'}</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {b.status === 'canceled'
                          ? 'Cancelled'
                          : [pending && `${pending} reminder${pending === 1 ? '' : 's'} to send`, sent && `${sent} sent`, failed && `${failed} failed`].filter(Boolean).join(' · ') || 'No reminders'}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent requests</CardTitle>
          <CardDescription>The last 20, kept for 30 days.</CardDescription>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing received yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {events.map((e) => {
                const st = EVENT_STYLE[e.status];
                return (
                  <li key={e.id} className="py-2.5">
                    <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setOpenEvent(openEvent === e.id ? null : e.id)}>
                      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs', st.className)}>{st.label}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{e.message}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {new Date(e.received_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </button>
                    {openEvent === e.id && (
                      <pre className="mt-2 max-h-60 overflow-auto rounded-md bg-muted p-3 text-[11px] text-foreground">{JSON.stringify(e.payload, null, 2)}</pre>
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

function StoreCard({
  name,
  setName,
  countryCode,
  setCountryCode,
  tagsText,
  setTagsText,
  value,
  paths,
  templates,
  onChange,
  onStop,
  saving,
  onSave,
}: {
  name: string;
  setName: (v: string) => void;
  countryCode: string;
  setCountryCode: (v: string) => void;
  tagsText: string;
  setTagsText: (v: string) => void;
  value: NonNullable<ReturnType<typeof asStore>>;
  paths: { path: string; value: string }[];
  templates: TemplateRow[];
  onChange: (v: NonNullable<ReturnType<typeof asStore>>) => void;
  onStop: () => void;
  saving: boolean;
  onSave: () => void;
}) {
  const platform = value.platform === 'shopify' ? 'Shopify' : 'WooCommerce';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">2. {platform} messages</CardTitle>
        <CardDescription>
          Orders and checkouts are read in {platform}&apos;s own format, so there are no fields to match. Customers are added as contacts with their phone,
          name and email.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="hook-name">Name (only your team sees this)</Label>
            <Input id="hook-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="map-cc">Country code for 10-digit numbers</Label>
            <Input id="map-cc" value={countryCode} maxLength={4} inputMode="numeric" onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, ''))} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="map-tags">Tag customers (comma separated)</Label>
            <Input id="map-tags" value={tagsText} placeholder={`${platform} customer`} onChange={(e) => setTagsText(e.target.value)} />
          </div>
        </div>
        <StoreSettings value={value} paths={paths} templates={templates} onChange={onChange} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={onStop} className="text-xs text-muted-foreground hover:text-foreground">
            Not a {platform} store? Use this webhook for something else
          </button>
          <Button onClick={onSave} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
            Save
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function StoreActivity({ orders, carts, showCarts }: { orders: StoreOrderRow[]; carts: StoreCartRow[]; showCarts: boolean }) {
  const reminded = carts.filter((c) => c.sent_at).length;
  const recoveredAfter = carts.filter((c) => c.status === 'recovered' && c.sent_at).length;
  const eventLabel = (k: string) => STORE_EVENTS.find((e) => e.key === k)?.label ?? k;
  return (
    <>
      {showCarts && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Abandoned carts</CardTitle>
            <CardDescription>The last 30 days. A cart counts as recovered when its order arrives after the reminder.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Carts with a phone</dt>
                <dd className="text-lg font-semibold tabular-nums text-foreground">{carts.length}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Reminders sent</dt>
                <dd className="text-lg font-semibold tabular-nums text-foreground">{reminded}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Recovered after reminder</dt>
                <dd className="text-lg font-semibold tabular-nums text-foreground">
                  {recoveredAfter}
                  {reminded > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">({Math.round((recoveredAfter / reminded) * 100)}%)</span>}
                </dd>
              </div>
            </dl>
            {carts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No abandoned carts yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {carts.slice(0, 10).map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-foreground">
                        {c.contacts?.name || c.contacts?.phone || 'Customer'}
                        {c.total ? ` · ${c.total}` : ''}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {new Date(c.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground" title={c.last_error ?? undefined}>
                      {CART_STATUS[c.status]}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent orders</CardTitle>
          <CardDescription>The last 10 updated by this store, and the messages sent for each.</CardDescription>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="text-sm text-muted-foreground">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate text-foreground">
                      {o.order_number || `#${o.external_id}`} · {o.status}
                      {o.total ? ` · ${o.total}` : ''}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{o.contacts?.name || o.contacts?.phone || 'No phone number'}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{o.events_sent.length ? `Sent: ${o.events_sent.map(eventLabel).join(', ')}` : 'No messages sent'}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
