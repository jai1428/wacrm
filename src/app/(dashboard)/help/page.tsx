'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, Search, Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { HELP_CATEGORIES, searchArticles } from '@/lib/help/articles';

export default function HelpPage() {
  const t = useTranslations('HelpPage');
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchArticles(query), [query]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <AskMetawox />

      <div className="relative max-w-lg">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('search')}
          aria-label={t('searchLabel')}
          className="border-border bg-card pl-8"
        />
      </div>

      {results.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('noMatch', { query })}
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

interface AskResult {
  answer: string | null;
  articles: { slug: string; title: string }[];
  reason?: string;
  error?: string;
}

/** "Ask Metawox": a how-to question answered from these help guides. */
function AskMetawox() {
  const t = useTranslations('HelpPage');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<AskResult | null>(null);

  async function ask() {
    const q = question.trim();
    if (q.length < 3) return;
    setAsking(true);
    setResult(null);
    try {
      const res = await fetch('/api/help/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = (await res.json().catch(() => ({}))) as AskResult;
      setResult(res.ok ? data : { answer: null, articles: [], error: data.error ?? t('error') });
    } catch {
      setResult({ answer: null, articles: [], error: t('error') });
    } finally {
      setAsking(false);
    }
  }

  return (
    <section aria-labelledby="ask-metawox" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h2 id="ask-metawox" className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Sparkles className="size-4 text-primary" aria-hidden />
        {t('ask')}
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="flex flex-col gap-2 sm:flex-row sm:items-start"
      >
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              ask();
            }
          }}
          rows={2}
          maxLength={500}
          placeholder={t('askPlaceholder')}
          aria-label={t('yourQuestion')}
          className="min-h-0 flex-1 border-border bg-background"
        />
        <Button type="submit" disabled={asking || question.trim().length < 3} className="sm:mt-0.5">
          {asking && <Loader2 className="size-4 animate-spin" />}
          {t('askButton')}
        </Button>
      </form>

      {result && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          {result.answer ? (
            <p className="whitespace-pre-line text-sm leading-6 text-foreground">{result.answer}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {result.error ??
                (result.reason === 'not_configured'
                  ? t('comingSoon')
                  : t('cantAnswer'))}{' '}
              {result.articles.length > 0 ? t('matching') : t('tryGuides')}
            </p>
          )}
          {result.articles.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {result.answer && <span className="text-muted-foreground">{t('from')}</span>}
              {result.articles.map((a) => (
                <Link key={a.slug} href={`/help/${a.slug}`} className="rounded-full border border-border px-2.5 py-1 text-foreground hover:bg-muted">
                  {a.title}
                </Link>
              ))}
            </div>
          )}
          {result.answer && <p className="text-[11px] text-muted-foreground">{t('aiNote')}</p>}
        </div>
      )}
    </section>
  );
}
