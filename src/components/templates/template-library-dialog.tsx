'use client';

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
import { INDUSTRIES, TEMPLATE_LIBRARY, type Industry, type LibraryTemplate } from '@/lib/templates/library';

/** Body text with the sample values filled in, as the customer will see it. */
function filled(t: LibraryTemplate): string {
  return t.body_text.replace(/\{\{(\d+)\}\}/g, (_, n) => t.body_samples[Number(n) - 1] ?? `{{${n}}}`);
}

function Preview({ t }: { t: LibraryTemplate }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <div className="max-w-sm rounded-lg rounded-tl-none bg-card p-3 text-sm text-foreground shadow-sm">
        {t.header_text && <p className="mb-1 font-semibold">{t.header_text}</p>}
        <p className="whitespace-pre-line">{filled(t)}</p>
        {t.footer_text && <p className="mt-1.5 text-xs text-muted-foreground">{t.footer_text}</p>}
      </div>
      {t.buttons && t.buttons.length > 0 && (
        <div className="mt-1 flex max-w-sm flex-col gap-1">
          {t.buttons.map((b, i) => (
            <span key={i} className="rounded-md bg-card px-3 py-1.5 text-center text-xs font-medium text-primary shadow-sm">
              {b.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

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
  const [industry, setIndustry] = useState<Industry | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(TEMPLATE_LIBRARY[0].id);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEMPLATE_LIBRARY.filter(
      (t) =>
        (industry === 'all' || t.industry === industry) &&
        (!q || `${t.title} ${t.useFor} ${t.body_text} ${t.industry}`.toLowerCase().includes(q)),
    );
  }, [industry, query]);

  const selected = list.find((t) => t.id === selectedId) ?? list[0] ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden border-border bg-popover sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">Template library</DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Ready-made templates written to pass Meta review. Pick one, change the wording and links to suit your
            business, then send it to Meta for approval.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Industry">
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
              {key === 'all' ? 'All' : key}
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
                placeholder="Search templates"
                className="pl-8"
                aria-label="Search templates"
              />
            </div>
            <ul className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
              {list.length === 0 && <li className="p-3 text-sm text-muted-foreground">No templates match.</li>}
              {list.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={cn(
                      'w-full rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected?.id === t.id ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{t.title}</span>
                      <span className="text-[11px] text-muted-foreground">{t.category}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {industry === 'all' ? `${t.industry}: ` : ''}
                      {t.useFor}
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
                  {selected.category} template · {selected.useFor}
                </p>
              </div>
              <Preview t={selected} />
              <p className="text-xs text-muted-foreground">
                Shown with sample values. {'{{1}}'}, {'{{2}}'} and so on are filled in for each customer when you send.
                {selected.buttons?.some((b) => b.type === 'URL') && ' Change the example.com links to your own before submitting.'}
                {selected.category === 'Marketing'
                  ? " Meta charges more for marketing templates than utility ones."
                  : ' Utility templates must be about something the customer did or asked for, with no offers.'}
              </p>
              <div>
                <Button onClick={() => onPick(selected)}>Use this template</Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
