import Link from "next/link";
import { BrandLockup } from "@/components/layout/brand-logo";

/**
 * Public legal pages (privacy policy, terms). These routes are not in
 * the middleware's protectedPaths list, so anyone can open them —
 * Meta's app review needs to fetch them without signing in.
 */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link href="/" aria-label="Metawox home">
            <BrandLockup size={32} />
          </Link>
          <nav className="flex gap-4 text-sm text-muted-foreground">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <article className="space-y-4 text-[15px] leading-7 [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6 [&_a]:text-primary [&_a]:underline">
          {children}
        </article>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto max-w-3xl px-6 py-6 text-sm text-muted-foreground">
          Metawox is a product of Growwlisting.
        </div>
      </footer>
    </div>
  );
}
