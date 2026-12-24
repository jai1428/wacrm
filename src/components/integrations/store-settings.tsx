'use client';

import { useTranslations } from 'next-intl';

import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CART_DELAYS, STORE_EVENTS, type StoreConfig, type StoreEvent } from '@/lib/integrations/store';

import { TemplateChoiceEditor, toChoice, type TemplateRow } from './template-choice';

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';


/** The WhatsApp message for each store event (roadmap #26). */
export function StoreSettings({
  value,
  paths,
  templates,
  onChange,
}: {
  value: StoreConfig;
  paths: { path: string; value: string }[];
  templates: TemplateRow[];
  onChange: (v: StoreConfig) => void;
}) {
  const t = useTranslations('StoreSettings');
  const ti = useTranslations('Integrations');
  const waitLabel = (m: number) => (m < 60 ? t('minutes', { count: m }) : m === 24 * 60 ? t('oneDay') : t('hours', { count: m / 60 }));
  const setEvent = (key: StoreEvent, template: StoreConfig['events'][number]['template']) => {
    const has = value.events.some((e) => e.key === key);
    onChange({
      ...value,
      events: has ? value.events.map((e) => (e.key === key ? { ...e, template } : e)) : [...value.events, { key, template }],
    });
  };

  return (
    <div className="space-y-3">
      {STORE_EVENTS.filter((ev) => ev.platforms.includes(value.platform)).map((ev) => {
        const tmpl = value.events.find((e) => e.key === ev.key)?.template ?? null;
        return (
          <div key={ev.key} className="space-y-3 rounded-lg border border-border p-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">{ti(`storeEvents.${ev.key}.label`)}</p>
                <p className="text-xs text-muted-foreground">{ti(`storeEvents.${ev.key}.hint`)}</p>
              </div>
              <Switch
                checked={!!tmpl}
                disabled={templates.length === 0}
                onCheckedChange={(v) => setEvent(ev.key, v ? toChoice(templates[0]) : null)}
                aria-label={t('messageFor', { event: ti(`storeEvents.${ev.key}.label`) })}
              />
            </div>
            {ev.key === 'cart_abandoned' && (
              <div className="space-y-1.5 sm:max-w-xs">
                <Label htmlFor="cart-delay" className="text-xs">
                  {t('sendAfter')}
                </Label>
                <select
                  id="cart-delay"
                  className={selectCls}
                  value={value.cart_delay_minutes}
                  onChange={(e) => onChange({ ...value, cart_delay_minutes: Number(e.target.value) })}
                >
                  {CART_DELAYS.map((m) => (
                    <option key={m} value={m}>
                      {t('withoutOrder', { wait: waitLabel(m) })}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {tmpl && (
              <TemplateChoiceEditor
                idPrefix={`store-${ev.key}`}
                value={tmpl}
                templates={templates}
                paths={paths}
                bookingFields={false}
                storeFields
                onChange={(c) => setEvent(ev.key, c)}
              />
            )}
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        {t('note')}
        {templates.length === 0 && ` ${t('needTemplate')}`}
      </p>
    </div>
  );
}
