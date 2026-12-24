'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { PhonePreview } from './phone-preview';
import { INDUSTRIES, TEMPLATE_LIBRARY, type Industry, type LibraryTemplate } from '@/lib/templates/library';

/**
 * Ready-made templates by industry. "Use this template" hands it to the
 * new template form, where it can be changed before sending to Meta.
 */
export function TemplateLibraryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (template: LibraryTemplate) => void;
}) {
  const t = useTranslations('TemplateLibrary');
  const [industry, setIndustry] = useState<Industry | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(TEMPLATE_LIBRARY[0].id);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEMPLATE_LIBRARY.filter(
      (x) =>
        (industry === 'all' || x.industry === industry) &&
        (!q || `${x.title} ${x.useFor} ${x.body_text} ${x.industry}`.toLowerCase().includes(q)),
    );
  }, [industry, query]);

  const selected = list.find((x) => x.id === selectedId) ?? list[0] ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden border-border bg-popover sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">{t('title')}</DialogTitle>
          <DialogDescription className="text-muted-foreground">{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('industry')}>
          {(['all', ...INDUSTRIES] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={industry === key}
              onClick={() => setIndustry(key)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                industry === key
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {key === 'all' ? t('all') : key}
            </button>
          ))}
        </div>

        <div className="grid min-h-0 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="flex min-h-0 flex-col gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search')}
                className="pl-8"
                aria-label={t('search')}
              />
            </div>
            <ul className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
              {list.length === 0 && <li className="p-3 text-sm text-muted-foreground">{t('noMatch')}</li>}
              {list.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(x.id)}
                    className={cn(
                      'w-full rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected?.id === x.id ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{x.title}</span>
                      <span className="text-[11px] text-muted-foreground">{x.category}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {industry === 'all' ? `${x.industry}: ` : ''}
                      {x.useFor}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {selected && (
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
              <div>
                <p className="text-sm font-semibold text-foreground">{selected.title}</p>
                <p className="text-xs text-muted-foreground">
                  {t('categoryTemplate', { category: selected.category })} · {selected.useFor}
                </p>
              </div>
              <PhonePreview
                headerFormat={selected.header_text ? 'text' : 'none'}
                headerText={selected.header_text}
                body={selected.body_text}
                bodySamples={selected.body_samples}
                footer={selected.footer_text}
                buttons={selected.buttons}
              />
              <p className="text-xs text-muted-foreground">
                {t('samples', { first: '{{1}}', second: '{{2}}' })}
                {selected.buttons?.some((b) => b.type === 'URL') && t('changeLinks')}
                {selected.category === 'Marketing' ? t('marketing') : t('utility')}
              </p>
              <div>
                <Button onClick={() => onPick(selected)}>{t('use')}</Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
