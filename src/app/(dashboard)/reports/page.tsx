import { Suspense } from 'react'

import { ReportsView } from '@/components/reports/reports-view'

/** Reports (roadmap #73): business, team and personal numbers for a period. */
export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <ReportsView />
    </Suspense>
  )
}
