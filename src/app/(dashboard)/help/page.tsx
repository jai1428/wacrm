'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { HELP_CATEGORIES, searchArticles } from '@/lib/help/articles';

export default function HelpPage() {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchArticles(query), [query]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Help</h1>
        <p className="mt-1 text-sm text-muted-foreground">Short guides to everything in Metawox.</p>
      </div>

      <div className="relative max-w-lg">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help, e.g. templates, import, follow-up"
          aria-label="Search help"
          className="border-border bg-card pl-8"
        />
      </div>

      {results.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing matches &quot;{query}&quot;. Try a shorter word, or message us on WhatsApp from the Wallets page.
        </p>
      ) : (
        HELP_CATEGORIES.map((cat) => {
          const items = results.filter((a) => a.category === cat);
          if (items.length === 0) return null;
          return (
            <section key={cat} aria-labelledby={`help-${cat}`} className="space-y-2">
              <h2 id={`help-${cat}`} className="text-sm font-semibold text-foreground">
                {cat}
              </h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {items.map((a) => (
                  <li key={a.slug}>
                    <Link
                      href={`/help/${a.slug}`}
                      className="block h-full rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
                    >
                      <span className="block text-sm font-medium text-foreground">{a.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{a.summary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
