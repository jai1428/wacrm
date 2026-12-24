'use client';

import { useTranslations } from 'next-intl';
import { ChevronLeft, Copy, ExternalLink, FileText, Image as ImageIcon, List, Phone, Play, Reply } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TemplateButton } from '@/types';
import { fillVariables, parseWaLine } from '@/lib/templates/wa-format';

export type PreviewHeader = 'none' | 'text' | 'image' | 'video' | 'document';

export interface PhonePreviewProps {
  businessName?: string;
  headerFormat?: PreviewHeader;
  headerText?: string;
  headerSample?: string;
  headerMediaUrl?: string;
  body: string;
  bodySamples?: string[];
  footer?: string;
  buttons?: TemplateButton[];
  className?: string;
}

function WaText({ text, className }: { text: string; className?: string }) {
  const lines = text.split('\n');
  return (
    <p className={cn('whitespace-pre-wrap break-words', className)}>
      {lines.map((line, i) => (
        <span key={i}>
          {parseWaLine(line).map((s, j) => (
            <span
              key={j}
              className={cn(
                s.bold && 'font-semibold',
                s.italic && 'italic',
                s.strike && 'line-through',
                s.mono && 'font-mono text-[11px]',
                s.variable && 'rounded bg-sky-100 px-0.5 text-sky-700',
              )}
            >
              {s.text}
            </span>
          ))}
          {i < lines.length - 1 && '\n'}
        </span>
      ))}
    </p>
  );
}

const BUTTON_ICON = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
} as const;

/**
 * How a template message looks in WhatsApp on a phone, updated as the
 * form changes. Sample values fill the {{n}} variables; empty ones stay
 * highlighted so it's clear what each customer will see changed.
 */
export function PhonePreview({
  businessName,
  headerFormat = 'none',
  headerText = '',
  headerSample = '',
  headerMediaUrl = '',
  body,
  bodySamples = [],
  footer = '',
  buttons = [],
  className,
}: PhonePreviewProps) {
  const t = useTranslations('PhonePreview');
  const name = businessName ?? t('business');
  const filledHeader = fillVariables(headerText, [headerSample]);
  const filledBody = fillVariables(body, bodySamples);
  const named = buttons.filter((b) => b.text.trim());
  // WhatsApp shows up to three buttons; with more, two plus "See all options".
  const shown = named.length > 3 ? named.slice(0, 2) : named;
  const initial = name.trim().charAt(0).toUpperCase() || 'B';

  return (
    <div className={cn('mx-auto w-[270px] select-none', className)} aria-label={t('label')} role="img">
      <div className="rounded-[2.2rem] border-[6px] border-neutral-800 bg-neutral-800 shadow-xl">
        <div className="overflow-hidden rounded-[1.7rem] bg-[#efeae2]">
          {/* Status bar */}
          <div className="flex items-center justify-between bg-[#075e54] px-4 pb-0.5 pt-1.5 text-[9px] font-medium text-white/90">
            <span>12:30</span>
            <span className="h-3 w-14 rounded-full bg-neutral-800" aria-hidden />
            <span>4G ▮▮▮</span>
          </div>
          {/* Chat header */}
          <div className="flex items-center gap-2 bg-[#075e54] px-2 pb-2 pt-1 text-white">
            <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden />
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-semibold">
              {initial}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold">{name}</span>
              <span className="block text-[9px] text-white/75">{t('businessAccount')}</span>
            </span>
          </div>

          {/* Messages */}
          <div className="flex min-h-[360px] flex-col justify-end gap-1 px-2.5 py-3">
            <span className="mx-auto mb-1 rounded-md bg-white/80 px-2 py-0.5 text-[9px] text-neutral-500 shadow-sm">{t('today')}</span>
            <div className="max-w-[92%]">
              <div className="rounded-lg rounded-tl-none bg-white p-1.5 text-[12px] leading-snug text-neutral-900 shadow-sm">
                {headerFormat === 'text' && filledHeader.trim() && (
                  <WaText text={filledHeader} className="px-1 pt-0.5 font-semibold" />
                )}
                {headerFormat === 'image' &&
                  (headerMediaUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- preview of the user's own media URL
                    <img src={headerMediaUrl} alt="" className="mb-1 max-h-36 w-full rounded-md object-cover" />
                  ) : (
                    <div className="mb-1 flex h-28 items-center justify-center rounded-md bg-neutral-200 text-neutral-500">
                      <ImageIcon className="h-7 w-7" aria-hidden />
                    </div>
                  ))}
                {headerFormat === 'video' && (
                  <div className="mb-1 flex h-28 items-center justify-center rounded-md bg-neutral-700 text-white">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40">
                      <Play className="h-4 w-4 fill-current" aria-hidden />
                    </span>
                  </div>
                )}
                {headerFormat === 'document' && (
                  <div className="mb-1 flex items-center gap-2 rounded-md bg-neutral-100 px-2 py-2 text-[11px] text-neutral-700">
                    <FileText className="h-6 w-6 shrink-0 text-rose-500" aria-hidden />
                    <span className="truncate">{t('document')}</span>
                  </div>
                )}
                <div className="px-1">
                  {filledBody.trim() ? (
                    <WaText text={filledBody} />
                  ) : (
                    <p className="italic text-neutral-400">{t('placeholder')}</p>
                  )}
                  {footer.trim() && <p className="mt-1 text-[10px] text-neutral-500">{footer}</p>}
                  <p className="mt-0.5 text-right text-[9px] text-neutral-400">12:30</p>
                </div>
              </div>
              {shown.length > 0 && (
                <div className="mt-0.5 flex flex-col gap-0.5">
                  {shown.map((b, i) => {
                    const Icon = BUTTON_ICON[b.type];
                    return (
                      <span
                        key={i}
                        className="flex items-center justify-center gap-1.5 rounded-lg bg-white px-2 py-1.5 text-[11px] font-medium text-sky-600 shadow-sm"
                      >
                        <Icon className="h-3 w-3" aria-hidden />
                        <span className="truncate">{b.text}</span>
                      </span>
                    );
                  })}
                  {named.length > 3 && (
                    <span className="flex items-center justify-center gap-1.5 rounded-lg bg-white px-2 py-1.5 text-[11px] font-medium text-sky-600 shadow-sm">
                      <List className="h-3 w-3" aria-hidden />
                      {t('seeAll')}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          {/* Composer */}
          <div className="flex items-center gap-1.5 px-2 pb-3">
            <span className="h-7 flex-1 rounded-full bg-white" />
            <span className="h-7 w-7 rounded-full bg-[#128c7e]" />
          </div>
        </div>
      </div>
    </div>
  );
}
