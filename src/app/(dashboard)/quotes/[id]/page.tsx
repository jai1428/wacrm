'use client'

import { useParams, useSearchParams } from 'next/navigation'

import { QuoteEditor } from '@/components/quotes/quote-editor'

/** /quotes/new (optionally ?contact=&deal=) or /quotes/:id. */
export default function QuotePage() {
  const { id } = useParams<{ id: string }>()
  const search = useSearchParams()
  const isNew = id === 'new'
  return <QuoteEditor key={id} id={isNew ? null : id} initialContactId={isNew ? search.get('contact') : null} initialDealId={isNew ? search.get('deal') : null} />
}
