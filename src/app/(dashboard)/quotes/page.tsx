'use client'

import { Suspense } from 'react'

import { QuotesView } from '@/components/quotes/quotes-view'

export default function QuotesPage() {
  return (
    <Suspense>
      <QuotesView />
    </Suspense>
  )
}
