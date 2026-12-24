'use client';

import { useTranslations } from 'next-intl';

import { Input } from '@/components/ui/input';
import { templateVarCount, type ParamSource, type TemplateChoice } from '@/lib/integrations/inbound';
import { SHIP_PARAM_KINDS } from '@/lib/integrations/shipping';
import { STORE_VARS } from '@/lib/integrations/store';

export interface TemplateRow {
  id: string;
  name: string;
  language: string | null;
  body_text: string;
}

const selectCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function PathSelect({
  id,
  value,
  paths,
  onChange,
  placeholder,
}: {
  id: string;
  value?: string;
  paths: { path: string; value: string }[];
  onChange: (v: string | undefined) => void;
  placeholder: string;
}) {
  const t = useTranslations('TemplateChoice');
  return (
    <select id={id} className={selectCls} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{placeholder}</option>
      {paths.map((p) => (
        <option key={p.path} value={p.path}>
          {p.path} — {p.value.slice(0, 40)}
        </option>
      ))}
      {value && !paths.some((p) => p.path === value) && <option value={value}>{t('notInSample', { value })}</option>}
    </select>
  );
}

export function toChoice(t: TemplateRow): TemplateChoice {
  return { id: t.id, name: t.name, language: t.language ?? 'en_US', params: [] };
}

/** Pick an approved template and fill each {{n}} from the data, the booking or fixed text. */
export function TemplateChoiceEditor({
  idPrefix,
  value,
  templates,
  paths,
  bookingFields,
  shipFields = false,
  storeFields = false,
  onChange,
}: {
  idPrefix: string;
  value: TemplateChoice;
  templates: TemplateRow[];
  paths: { path: string; value: string }[];
  bookingFields: boolean;
  shipFields?: boolean;
  storeFields?: boolean;
  onChange: (v: TemplateChoice) => void;
}) {
  const t = useTranslations('TemplateChoice');
  const ti = useTranslations('Integrations');
  const selected = templates.find((x) => x.id === value.id);
  const count = templateVarCount(selected?.body_text);
  const setParam = (i: number, p: ParamSource) => {
    const params = [...value.params];
    params[i] = p;
    onChange({ ...value, params });
  };

  return (
    <div className="space-y-3">
      <select
        aria-label={t('template')}
        className={selectCls}
        value={value.id}
        onChange={(e) => {
          const row = templates.find((x) => x.id === e.target.value);
          if (row) onChange(toChoice(row));
        }}
      >
        {!selected && <option value={value.id}>{t('noLongerApproved', { name: value.name })}</option>}
        {templates.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name} ({row.language})
          </option>
        ))}
      </select>
      {selected && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-foreground">{selected.body_text}</p>}
      {Array.from({ length: count }, (_, i) => {
        const p = value.params[i];
        return (
          <div key={i} className="grid gap-2 sm:grid-cols-[60px_170px_minmax(0,1fr)] sm:items-center">
            <span className="font-mono text-xs text-muted-foreground">{`{{${i + 1}}}`}</span>
            <select
              aria-label={t('varSource', { n: i + 1 })}
              className={selectCls}
              value={p ? (p.kind === 'store' ? `store:${p.key}` : p.kind) : ''}
              onChange={(e) => {
                const k = e.target.value;
                setParam(
                  i,
                  k.startsWith('store:')
                    ? { kind: 'store', key: k.slice(6) }
                    : k === 'path'
                    ? { kind: 'path', path: paths[0]?.path ?? '' }
                    : k === 'text'
                      ? { kind: 'text', text: '' }
                      : ({ kind: k } as ParamSource),
                );
              }}
            >
              <option value="" disabled>
                {t('choose')}
              </option>
              <option value="name">{t('firstName')}</option>
              {bookingFields && <option value="booking_time">{t('bookingTime')}</option>}
              {bookingFields && <option value="booking_title">{t('bookingTitle')}</option>}
              {bookingFields && <option value="booking_link">{t('meetingLink')}</option>}
              {shipFields &&
                SHIP_PARAM_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {ti(`shipVars.${k.kind}`)}
                  </option>
                ))}
              {storeFields &&
                STORE_VARS.map((v) => (
                  <option key={v.key} value={`store:${v.key}`}>
                    {ti(`storeVars.${v.key}`)}
                  </option>
                ))}
              <option value="path">{t('aField')}</option>
              <option value="text">{t('fixedText')}</option>
            </select>
            {p?.kind === 'path' && (
              <PathSelect id={`${idPrefix}-var-${i}`} value={p.path} paths={paths} onChange={(v) => setParam(i, { kind: 'path', path: v ?? '' })} placeholder={t('chooseField')} />
            )}
            {p?.kind === 'text' && <Input aria-label={t('varText', { n: i + 1 })} value={p.text} onChange={(e) => setParam(i, { kind: 'text', text: e.target.value })} />}
          </div>
        );
      })}
    </div>
  );
}

/** Variables still to fill for a template choice. */
export function missingParams(value: TemplateChoice, templates: TemplateRow[]): number {
  const t = templates.find((x) => x.id === value.id);
  const count = templateVarCount(t?.body_text);
  let missing = 0;
  for (let i = 0; i < count; i++) if (!value.params[i]) missing++;
  return missing;
}
