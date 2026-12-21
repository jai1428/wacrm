/**
 * Public legal pages (privacy policy, terms). These routes are not in
 * the middleware's protectedPaths list, so anyone can open them —
 * Meta's app review needs to fetch them without signing in. The shared
 * marketing header and footer come from the parent layout.
 */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-5 py-12">
      <article className="space-y-4 text-[15px] leading-7 [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6 [&_a]:text-primary [&_a]:underline">
        {children}
      </article>
    </div>
  );
}
