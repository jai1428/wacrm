import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { quoteLabel } from '@/lib/quotes/quotes'
import { formatDate, loadPublicQuote, markViewed, quoteLayout } from '@/lib/quotes/server'
import { RespondForm } from './respond-form'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Quotation', robots: { index: false, follow: false } }

/**
 * The customer's view of a quotation (roadmap #82): no sign-in, the
 * link's token is the key. Shows the quotation, lets the customer
 * download the PDF and accept or decline.
 */
export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const db = supabaseAdmin()
  const p = await loadPublicQuote(db, token)
  if (!p || p.quote.status === 'draft') notFound()
  await markViewed(db, p).catch(() => {})
  const q = p.quote
  const b = q.snapshot?.business
  const c = q.snapshot?.customer
  const { lines, totals } = quoteLayout(q)
  const label = quoteLabel(q, '')
  const state = q.status === 'accepted' ? 'accepted' : q.status === 'declined' ? 'declined' : q.status === 'replaced' ? 'replaced' : p.expired ? 'expired' : 'open'

  return (
    <main className="min-h-screen bg-muted/40 px-4 py-8 text-foreground">
      <div className="mx-auto max-w-3xl space-y-4">
        <article className="rounded-xl border border-border bg-background p-6 shadow-sm sm:p-10">
          <header className="flex flex-wrap items-start justify-between gap-6">
            <div className="min-w-0">
              {b?.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={b.logoUrl.startsWith('https://') ? b.logoUrl : `/api/quotes/public/${token}/logo`} alt={b.name ?? ''} className="mb-3 h-12 w-auto max-w-[200px] object-contain" />
              ) : null}
              {b?.name ? <h1 className="text-xl font-semibold">{b.name}</h1> : null}
              <div className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                {b?.address ? <p className="whitespace-pre-line">{b.address}</p> : null}
                {b?.taxId ? <p>GSTIN {b.taxId}</p> : null}
                {b?.phone || b?.email ? <p>{[b.phone, b.email].filter(Boolean).join(' · ')}</p> : null}
              </div>
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold tracking-tight text-muted-foreground">Quotation</p>
              <dl className="mt-2 grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Number</dt>
                <dd className="font-medium">{label}</dd>
                <dt className="text-muted-foreground">Date</dt>
                <dd className="font-medium">{formatDate((q.sentAt ?? q.createdAt).slice(0, 10))}</dd>
                {q.validUntil ? (
                  <>
                    <dt className="text-muted-foreground">Valid until</dt>
                    <dd className="font-medium">{formatDate(q.validUntil)}</dd>
                  </>
                ) : null}
              </dl>
            </div>
          </header>

          <section className="mt-8 border-t border-border pt-5">
            <p className="text-xs text-muted-foreground">Quotation for</p>
            <p className="text-base font-semibold">{c?.name || c?.phone || 'Customer'}</p>
            {c?.company ? <p className="text-sm">{c.company}</p> : null}
            {c?.name && c?.phone ? <p className="text-sm text-muted-foreground">{c.phone}</p> : null}
          </section>

          {q.title ? <h2 className="mt-6 text-lg font-semibold">{q.title}</h2> : null}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="bg-muted text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 text-right font-medium">Qty</th>
                  <th className="px-3 py-2 text-right font-medium">Rate</th>
                  <th className="px-3 py-2 text-right font-medium">Disc.</th>
                  <th className="px-3 py-2 text-right font-medium">{q.taxMode === 'igst' ? 'IGST' : 'GST'}</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="border-b border-border align-top">
                    <td className="px-3 py-2.5">
                      <p>{l.name}</p>
                      {l.description ? <p className="text-xs text-muted-foreground">{l.description}</p> : null}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{l.qty}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{l.rate}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{l.discount}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{l.tax}</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">{l.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="ml-auto mt-4 max-w-xs space-y-1.5 text-sm">
            {totals.map((t) => (
              <div key={t.label} className={t.strong ? 'flex justify-between rounded-md bg-muted px-3 py-2 text-base font-semibold' : 'flex justify-between px-3 text-muted-foreground'}>
                <dt>{t.label}</dt>
                <dd className={t.strong ? 'tabular-nums' : 'tabular-nums text-foreground'}>{t.value}</dd>
              </div>
            ))}
          </dl>

          {q.notes ? (
            <section className="mt-8">
              <h3 className="text-sm font-semibold">Notes</h3>
              <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{q.notes}</p>
            </section>
          ) : null}
          {q.terms ? (
            <section className="mt-5">
              <h3 className="text-sm font-semibold">Terms and conditions</h3>
              <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{q.terms}</p>
            </section>
          ) : null}
        </article>

        <RespondForm
          token={token}
          state={state}
          respondedName={q.responseName}
          respondedAt={q.acceptedAt ?? q.declinedAt}
          business={b?.name ?? null}
          phone={b?.phone ?? null}
        />
      </div>
    </main>
  )
}
