import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';
import { findArticle, HELP_ARTICLES } from '@/lib/help/articles';

export function generateStaticParams() {
  return HELP_ARTICLES.map((a) => ({ slug: a.slug }));
}

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = findArticle(slug);
  if (!article) notFound();
  const related = HELP_ARTICLES.filter((a) => a.category === article.category && a.slug !== article.slug).slice(0, 3);

  return (
    <article className="mx-auto max-w-2xl space-y-6">
      <Link href="/help" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        All help
      </Link>
      <header>
        <p className="text-xs font-medium text-primary">{article.category}</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground">{article.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{article.summary}</p>
      </header>

      {article.sections.map((s, i) => (
        <section key={i} className="space-y-2">
          {s.heading && <h2 className="text-base font-semibold text-foreground">{s.heading}</h2>}
          {s.paragraphs?.map((p, k) => (
            <p key={k} className="text-sm leading-6 text-foreground/90">
              {p}
            </p>
          ))}
          {s.steps && (
            <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-6 text-foreground/90">
              {s.steps.map((step, k) => (
                <li key={k}>{step}</li>
              ))}
            </ol>
          )}
        </section>
      ))}

      {article.links && article.links.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          {article.links.map((l) => (
            <Link key={l.href} href={l.href} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {l.label}
            </Link>
          ))}
        </div>
      )}

      {related.length > 0 && (
        <aside className="space-y-2 border-t border-border pt-4">
          <p className="text-sm font-semibold text-foreground">Related</p>
          <ul className="space-y-1">
            {related.map((a) => (
              <li key={a.slug}>
                <Link href={`/help/${a.slug}`} className="text-sm text-primary hover:underline">
                  {a.title}
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </article>
  );
}
