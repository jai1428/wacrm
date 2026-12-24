'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { SHIP_STAGES, type ShippingConfig } from '@/lib/integrations/shipping';

import { PathSelect, TemplateChoiceEditor, toChoice, type TemplateRow } from './template-choice';

/** Which fields describe a shipment, and the message for each stage (roadmap #27). */
export function ShippingSettings({
  value,
  paths,
  templates,
  shiprocketConnected,
  onChange,
}: {
  value: ShippingConfig;
  paths: { path: string; value: string }[];
  templates: TemplateRow[];
  shiprocketConnected: boolean;
  onChange: (v: ShippingConfig) => void;
}) {
  const set = (patch: Partial<ShippingConfig>) => onChange({ ...value, ...patch });
  const setStage = (key: string, patch: Partial<ShippingConfig['stages'][number]>) =>
    set({ stages: value.stages.map((s) => (s.key === key ? { ...s, ...patch } : s)) });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sh-status">Status (required)</Label>
          <PathSelect id="sh-status" value={value.status_path} paths={paths} onChange={(v) => set({ status_path: v })} placeholder="Choose a field" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sh-awb">AWB / tracking number</Label>
          <PathSelect id="sh-awb" value={value.awb_path} paths={paths} onChange={(v) => set({ awb_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sh-order">Order number</Label>
          <PathSelect id="sh-order" value={value.order_path} paths={paths} onChange={(v) => set({ order_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sh-courier">Courier</Label>
          <PathSelect id="sh-courier" value={value.courier_path} paths={paths} onChange={(v) => set({ courier_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sh-eta">Expected delivery</Label>
          <PathSelect id="sh-eta" value={value.eta_path} paths={paths} onChange={(v) => set({ eta_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sh-link">Tracking page ({'{awb}'} and {'{order}'} are filled in)</Label>
          <Input id="sh-link" value={value.tracking_url} placeholder="https://yourstore.com/track/{awb}" onChange={(e) => set({ tracking_url: e.target.value })} />
        </div>
      </div>

      <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
        <div>
          <p className="text-sm font-medium text-foreground">Look up the phone number in Shiprocket</p>
          <p className="text-xs text-muted-foreground">
            Shiprocket&apos;s updates don&apos;t include the customer&apos;s number. Turn this on to fetch it from the order.{' '}
            {shiprocketConnected ? 'Shiprocket API user connected.' : 'Connect a Shiprocket API user under Connect a source first.'}
          </p>
        </div>
        <Switch
          checked={value.phone_lookup === 'shiprocket'}
          onCheckedChange={(v) => set({ phone_lookup: v ? 'shiprocket' : 'none' })}
          aria-label="Look up the phone number in Shiprocket"
        />
      </div>
      {value.phone_lookup === 'shiprocket' && (
        <div className="space-y-1.5">
          <Label htmlFor="sh-sr-order">Shiprocket order ID field</Label>
          <PathSelect id="sh-sr-order" value={value.provider_order_path} paths={paths} onChange={(v) => set({ provider_order_path: v })} placeholder="Choose a field (sr_order_id)" />
        </div>
      )}

      <div className="space-y-3">
        <p className="text-sm font-medium text-foreground">Messages by stage</p>
        <p className="text-xs text-muted-foreground">Each stage is messaged once per shipment. Statuses are matched by name, for example IN TRANSIT.</p>
        {SHIP_STAGES.map((st) => {
          const cfg = value.stages.find((s) => s.key === st.key) ?? { key: st.key, match: [], template: null };
          return (
            <div key={st.key} className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-foreground">{st.label}</p>
                  <p className="text-xs text-muted-foreground">{st.hint}</p>
                </div>
                <Switch
                  checked={!!cfg.template}
                  disabled={templates.length === 0}
                  onCheckedChange={(v) => {
                    if (!value.stages.some((s) => s.key === st.key)) set({ stages: [...value.stages, { ...cfg, template: v ? toChoice(templates[0]) : null }] });
                    else setStage(st.key, { template: v ? toChoice(templates[0]) : null });
                  }}
                  aria-label={`Message when ${st.label}`}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`sh-match-${st.key}`} className="text-xs">Statuses that mean {st.label.toLowerCase()} (comma separated)</Label>
                <Input
                  id={`sh-match-${st.key}`}
                  value={cfg.match.join(', ')}
                  onChange={(e) => {
                    const match = e.target.value.split(',').map((m) => m.trim()).filter(Boolean);
                    if (!value.stages.some((s) => s.key === st.key)) set({ stages: [...value.stages, { ...cfg, match }] });
                    else setStage(st.key, { match });
                  }}
                />
              </div>
              {cfg.template && (
                <TemplateChoiceEditor
                  idPrefix={`ship-${st.key}`}
                  value={cfg.template}
                  templates={templates}
                  paths={paths}
                  bookingFields={false}
                  shipFields
                  onChange={(t) => setStage(st.key, { template: t })}
                />
              )}
            </div>
          );
        })}
        {templates.length === 0 && <p className="text-xs text-muted-foreground">Messages are WhatsApp templates. Get one approved in Templates first.</p>}
      </div>
    </div>
  );
}
