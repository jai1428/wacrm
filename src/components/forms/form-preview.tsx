'use client';

import { useTranslations } from 'next-intl';
import { CalendarDays, ChevronDown, ClipboardList, X } from 'lucide-react';

import type { FormDef, FormField } from '@/lib/forms/form-def';
import { cn } from '@/lib/utils';

function PreviewField({ f }: { f: FormField }) {
  const t = useTranslations('FormPreview');
  const label = (
    <span className="text-[11px] text-neutral-500">
      {f.label || t('question')}
      {!f.required && t('optional')}
    </span>
  );
  const helper = f.helper ? <span className="mt-0.5 block text-[10px] text-neutral-400">{f.helper}</span> : null;
  const options = (f.options ?? []).filter((o) => o.trim());

  switch (f.type) {
    case 'dropdown':
      return (
        <div>
          <div className="flex items-center justify-between rounded-md border border-neutral-300 px-2.5 py-2">
            <span className="text-xs text-neutral-500">{f.label || t('chooseOne')}</span>
            <ChevronDown className="size-3.5 text-neutral-400" aria-hidden />
          </div>
        </div>
      );
    case 'choice':
    case 'checkboxes':
      return (
        <div>
          <p className="mb-1.5 text-xs font-medium text-neutral-800">{f.label || t('question')}</p>
          <ul className="space-y-1.5">
            {(options.length ? options : [t('option')]).slice(0, 6).map((o) => (
              <li key={o} className="flex items-center gap-2 text-xs text-neutral-700">
                <span className={cn('size-3.5 shrink-0 border border-neutral-400', f.type === 'choice' ? 'rounded-full' : 'rounded-sm')} />
                {o}
              </li>
            ))}
            {options.length > 6 && <li className="text-[10px] text-neutral-400">{t('more', { count: options.length - 6 })}</li>}
          </ul>
        </div>
      );
    case 'opt_in':
      return (
        <div className="flex items-start gap-2 text-xs text-neutral-700">
          <span className="mt-0.5 size-3.5 shrink-0 rounded-sm border border-neutral-400" />
          {f.label || t('agree')}
        </div>
      );
    case 'date':
      return (
        <div>
          <div className="flex items-center justify-between rounded-md border border-neutral-300 px-2.5 py-2">
            {label}
            <CalendarDays className="size-3.5 text-neutral-400" aria-hidden />
          </div>
          {helper}
        </div>
      );
    case 'textarea':
      return (
        <div>
          <div className="h-14 rounded-md border border-neutral-300 px-2.5 py-2">{label}</div>
          {helper}
        </div>
      );
    default:
      return (
        <div>
          <div className="rounded-md border border-neutral-300 px-2.5 py-2">{label}</div>
          {helper}
        </div>
      );
  }
}

/**
 * How the form looks on a phone: the chat message with its button, then
 * the form sheet WhatsApp opens. Approximate; WhatsApp draws the real one.
 */
export function FormPreview({ def, messageBody, buttonLabel }: { def: FormDef; messageBody: string; buttonLabel: string }) {
  const t = useTranslations('FormPreview');
  return (
    <div className="mx-auto w-full max-w-[300px]">
      <div className="overflow-hidden rounded-[28px] border-[6px] border-neutral-800 bg-neutral-800 shadow-sm">
        {/* Chat */}
        <div className="bg-[#efeae2] px-3 pb-3 pt-4">
          <div className="max-w-[85%] rounded-lg rounded-tl-none bg-white text-xs text-neutral-800 shadow-sm">
            <p className="whitespace-pre-wrap px-2.5 pt-2">{messageBody || t('yourMessage')}</p>
            <p className="px-2.5 pb-1 pt-0.5 text-right text-[9px] text-neutral-400">10:30</p>
            <div className="flex items-center justify-center gap-1.5 border-t border-neutral-200 py-2 text-[#027eb5]">
              <ClipboardList className="size-3.5" aria-hidden />
              {buttonLabel || t('openForm')}
            </div>
          </div>
        </div>
        {/* Form sheet */}
        <div className="rounded-t-2xl bg-white">
          <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2.5">
            <X className="size-4 text-neutral-500" aria-hidden />
            <p className="flex-1 truncate text-center text-sm font-medium text-neutral-900">{def.title || t('formTitle')}</p>
            <span className="size-4" />
          </div>
          <div className="max-h-[380px] space-y-3 overflow-y-auto px-3 py-3">
            {def.intro && <p className="whitespace-pre-wrap text-xs text-neutral-700">{def.intro}</p>}
            {def.fields.map((f) => (
              <PreviewField key={f.key} f={f} />
            ))}
            {def.fields.length === 0 && <p className="text-xs text-neutral-400">{t('addQuestions')}</p>}
          </div>
          <div className="border-t border-neutral-200 px-3 py-2.5">
            <div className="rounded-full bg-[#1daa61] py-2 text-center text-xs font-medium text-white">{def.submit_label || t('submit')}</div>
            <p className="mt-1.5 text-center text-[9px] text-neutral-400">{t('managed')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
