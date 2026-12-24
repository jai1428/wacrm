'use client';

import { Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BOOKING_TIME_ZONES, type BookingConfig } from '@/lib/integrations/inbound';

import { PathSelect, TemplateChoiceEditor, toChoice, type TemplateRow } from './template-choice';

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

const WHEN = [
  { minutes: 1440, label: '1 day before' },
  { minutes: 720, label: '12 hours before' },
  { minutes: 180, label: '3 hours before' },
  { minutes: 120, label: '2 hours before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 30, label: '30 minutes before' },
  { minutes: 15, label: '15 minutes before' },
];

/** Which fields describe the booking, and the reminders to send before it (roadmap #31). */
export function BookingSettings({
  value,
  paths,
  templates,
  onChange,
}: {
  value: BookingConfig;
  paths: { path: string; value: string }[];
  templates: TemplateRow[];
  onChange: (v: BookingConfig) => void;
}) {
  const set = (patch: Partial<BookingConfig>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="bk-start">Booking date and time (required)</Label>
          <PathSelect id="bk-start" value={value.start_path} paths={paths} onChange={(v) => set({ start_path: v })} placeholder="Choose a field" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bk-tz">Show times in</Label>
          <select id="bk-tz" className={selectCls} value={value.time_zone} onChange={(e) => set({ time_zone: e.target.value })}>
            {BOOKING_TIME_ZONES.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bk-title">Title</Label>
          <PathSelect id="bk-title" value={value.title_path} paths={paths} onChange={(v) => set({ title_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bk-link">Meeting link</Label>
          <PathSelect id="bk-link" value={value.link_path} paths={paths} onChange={(v) => set({ link_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bk-id">Booking ID (to match cancellations)</Label>
          <PathSelect id="bk-id" value={value.id_path} paths={paths} onChange={(v) => set({ id_path: v })} placeholder="Don't use" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bk-cancel">Cancelled when this field…</Label>
          <PathSelect id="bk-cancel" value={value.cancel_path} paths={paths} onChange={(v) => set({ cancel_path: v })} placeholder="Never" />
        </div>
        {value.cancel_path && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bk-cancel-values">…equals (comma separated)</Label>
            <Input
              id="bk-cancel-values"
              value={value.cancel_values.join(', ')}
              placeholder="invitee.canceled, cancelled"
              onChange={(e) => set({ cancel_values: e.target.value.split(',').map((v) => v.trim()).filter(Boolean) })}
            />
          </div>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium text-foreground">Reminders</p>
        {value.reminders.length === 0 && <p className="text-xs text-muted-foreground">No reminders yet. Most businesses send one a day before and one an hour before.</p>}
        {value.reminders.map((r, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <select
                aria-label="When"
                className={selectCls}
                value={WHEN.some((w) => w.minutes === r.minutes_before) ? r.minutes_before : 'custom'}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  if (Number.isFinite(m)) set({ reminders: value.reminders.map((x, j) => (j === i ? { ...x, minutes_before: m } : x)) });
                }}
              >
                {WHEN.map((w) => (
                  <option key={w.minutes} value={w.minutes}>
                    {w.label}
                  </option>
                ))}
                {!WHEN.some((w) => w.minutes === r.minutes_before) && <option value="custom">{r.minutes_before} minutes before</option>}
              </select>
              <Button variant="ghost" size="sm" className="size-8 shrink-0 p-0" aria-label="Remove reminder" onClick={() => set({ reminders: value.reminders.filter((_, j) => j !== i) })}>
                <X className="size-3.5" />
              </Button>
            </div>
            <TemplateChoiceEditor
              idPrefix={`rem-${i}`}
              value={r.template}
              templates={templates}
              paths={paths}
              bookingFields
              onChange={(t) => set({ reminders: value.reminders.map((x, j) => (j === i ? { ...x, template: t } : x)) })}
            />
          </div>
        ))}
        {templates.length > 0 ? (
          value.reminders.length < 4 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const used = new Set(value.reminders.map((r) => r.minutes_before));
                const when = WHEN.find((w) => !used.has(w.minutes) && (w.minutes === 1440 || w.minutes === 60))?.minutes ?? 120;
                set({ reminders: [...value.reminders, { minutes_before: when, template: toChoice(templates[0]) }] });
              }}
            >
              <Plus className="size-3.5" aria-hidden />
              Add a reminder
            </Button>
          )
        ) : (
          <p className="text-xs text-muted-foreground">Reminders are WhatsApp templates. Get one approved in Templates first.</p>
        )}
      </div>
    </div>
  );
}
