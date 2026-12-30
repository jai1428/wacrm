import type { Metadata } from "next";
import { CodeBlock, CodeTabs } from "@/components/developers/code";
import { DocTable, FieldTable, InlineCode, MethodBadge, Rich } from "@/components/developers/parts";
import { SITE_URL } from "@/content/marketing";
import { API_BASE_PATH, ENDPOINT_GROUPS, endpointsIn, type Endpoint } from "@/lib/developers/spec";
import { SNIPPET_LANGUAGES, buildSnippet, type SnippetLanguage } from "@/lib/developers/snippets";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `API reference: ${BRAND.name} WhatsApp API`,
  description:
    `Every ${BRAND.name} API call: send WhatsApp messages and templates, contacts, conversations, broadcasts and webhooks, with request fields, scopes and examples.`,
  alternates: { canonical: `${SITE_URL}/developers/reference` },
};

function EndpointCard({ e }: { e: Endpoint }) {
  const snippets = Object.fromEntries(
    SNIPPET_LANGUAGES.map((l) => [l.id, buildSnippet(l.id, e, SITE_URL)])
  ) as Record<SnippetLanguage, string>;
  const hasFields = Boolean(e.pathParams || e.query || e.body || e.errors);
  return (
    <article id={e.id} className="scroll-mt-24 space-y-5 border-t border-border pt-8">
      <div className="space-y-2">
        <h3 className="text-xl font-semibold">
          <a href={`#${e.id}`} className="hover:underline">{e.title}</a>
        </h3>
        <p className="flex flex-wrap items-center gap-2">
          <MethodBadge method={e.method} />
          <span className="break-all font-mono text-sm">{API_BASE_PATH}{e.path}</span>
        </p>
        <p className="text-sm text-muted-foreground">
          {e.scope ? (
            <>Scope: <InlineCode>{e.scope}</InlineCode></>
          ) : (
            "No scope needed"
          )}
          {e.paginated && ". Returns pages of results."}
        </p>
      </div>
      <p className="max-w-2xl leading-7">{e.summary}</p>
      {e.notes && (
        <ul className="max-w-2xl list-disc space-y-1.5 pl-6 leading-7">
          {e.notes.map((n) => (
            <li key={n}><Rich text={n} /></li>
          ))}
        </ul>
      )}
      <div className={`grid gap-6 ${hasFields ? "xl:grid-cols-2" : "max-w-3xl"}`}>
        {hasFields && (
        <div className="min-w-0 space-y-6">
          {e.pathParams && <FieldTable caption="Path" fields={e.pathParams} />}
          {e.query && <FieldTable caption="Query" fields={e.query} />}
          {e.body && <FieldTable caption="Body (JSON)" fields={e.body} />}
          {e.errors && (
            <div>
              <p className="mb-2 text-sm font-semibold">Other errors</p>
              <DocTable
                head={["Status", "Code", "When"]}
                rows={e.errors.map((x) => [String(x.status), <InlineCode key="c">{x.code}</InlineCode>, x.when])}
              />
            </div>
          )}
        </div>
        )}
        <div className="min-w-0 space-y-4">
          <CodeTabs title={e.title} snippets={snippets} />
          <CodeBlock label={`Response ${e.status}`} code={JSON.stringify(e.responseExample, null, 2)} />
        </div>
      </div>
    </article>
  );
}

export default function ReferencePage() {
  return (
    <div className="space-y-14">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">API reference</h1>
        <p className="mt-3 text-lg leading-8 text-muted-foreground">
          Every call, with the scope it needs, the fields it takes and what it returns. All paths start with{" "}
          <span className="font-mono text-base text-foreground">{SITE_URL}{API_BASE_PATH}</span>.
        </p>
      </header>
      {ENDPOINT_GROUPS.map((g) => (
        <section key={g.id} id={g.id} className="scroll-mt-24 space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight">{g.title}</h2>
          <p className="text-muted-foreground">{g.blurb}</p>
          {endpointsIn(g.id).length > 1 && (
            <ul className="flex flex-wrap gap-x-5 gap-y-1 pb-2 text-sm">
              {endpointsIn(g.id).map((e) => (
                <li key={e.id}>
                  <a href={`#${e.id}`} className="text-primary hover:underline">{e.title}</a>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-10">
            {endpointsIn(g.id).map((e) => (
              <EndpointCard key={e.id} e={e} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
