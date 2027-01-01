'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { createClient } from '@/lib/supabase/client'
import type { Period } from '@/lib/reports/period'
import { parseTargets, type DrillRequest, type Target } from '@/lib/reports/report'
import { DrillSheet } from './drill-sheet'

interface ReportContextValue {
  period: Period
  /** Opens the list of contacts or deals behind a number. */
  drill: (req: DrillRequest) => void
  targets: Target[]
  reloadTargets: () => void
}

const ReportContext = createContext<ReportContextValue | null>(null)

/** Shared by every tab of the Reports page: the period, drill-down and targets. */
export function ReportProvider({ period, children }: { period: Period; children: ReactNode }) {
  const [req, setReq] = useState<DrillRequest | null>(null)
  const [targets, setTargets] = useState<Target[]>([])
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    createClient()
      .from('report_targets')
      .select('user_id, metric, monthly')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[reports] targets failed:', error)
        setTargets(parseTargets(data ?? []))
      })
    return () => {
      cancelled = true
    }
  }, [version])

  const reloadTargets = useCallback(() => setVersion((v) => v + 1), [])
  const value = useMemo(() => ({ period, drill: setReq, targets, reloadTargets }), [period, targets, reloadTargets])

  return (
    <ReportContext.Provider value={value}>
      {children}
      <DrillSheet request={req} period={period} onClose={() => setReq(null)} />
    </ReportContext.Provider>
  )
}

export function useReportContext(): ReportContextValue {
  const ctx = useContext(ReportContext)
  if (!ctx) throw new Error('useReportContext outside ReportProvider')
  return ctx
}
