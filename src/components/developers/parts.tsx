import type { Field, HttpMethod } from "@/lib/developers/spec";

const METHOD_STYLE: Record<HttpMethod, string> = {
  GET: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:ring-sky-800",
  POST: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-800",
  PATCH: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-800",
  DELETE: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-800",
};

export function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span className={`inline-flex min-w-[3.75rem] justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold ring-1 ring-inset ${METHOD_STYLE[method]}`}>
      {method}
    </span>
  );
}

export function InlineCode({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>;
}

/** Renders `backticks` in plain spec text as inline code. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/`([^`]+)`/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <InlineCode key={i}>{p}</InlineCode> : p))}
    </>
  );
}

export function FieldTable({ fields, caption }: { fields: Field[]; caption: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="mb-2 text-left text-sm font-semibold">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">Name</th>
            <th scope="col" className="py-2 pr-4 font-medium">Type</th>
            <th scope="col" className="py-2 font-medium">Description</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f.name} className="border-b border-border/60 align-top">
              <td className="py-2.5 pr-4 font-mono text-[13px]">
                {f.name}
                {f.required && <span className="ml-1.5 font-sans text-xs font-medium text-rose-600 dark:text-rose-400">required</span>}
              </td>
              <td className="py-2.5 pr-4 font-mono text-[13px] text-muted-foreground">
                {f.type === "array" ? `${f.items ?? "string"}[]` : f.type}
              </td>
              <td className="py-2.5 leading-6">
                {f.description}
                {f.enum && (
                  <span className="mt-1 block text-muted-foreground">
                    One of{" "}
                    {f.enum.map((v, i) => (
                      <span key={v}>
                        {i > 0 && ", "}
                        <InlineCode>{v}</InlineCode>
                      </span>
                    ))}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DocTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            {head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/60 align-top">
              {r.map((c, j) => (
                <td key={j} className="py-2.5 pr-4 leading-6">{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DocSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 border-t border-border pt-10 first:border-t-0 first:pt-0">
      <h2 className="text-2xl font-semibold tracking-tight">
        <a href={`#${id}`} className="hover:underline">{title}</a>
      </h2>
      {children}
    </section>
  );
}
