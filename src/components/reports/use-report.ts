'use client'

import { useEffect, useState } from 'react'

import { createClient } from '@/lib/supabase/client'
import { browserTimeZone } from '@/lib/dashboard/overview'
import type { Period } from '@/lib/reports/period'

type State<T> = { key: string; data: T | null; error: boolean }

/**
 * Loads one report function for a period. A newer period replaces the
 * answer to an older one, so switching quickly never shows stale numbers.
 */
export function useReport<T>(fn: 'report_business' | 'report_team' | 'report_trend' | 'report_health' | 'report_stages', period: Period, parse: (raw: unknown) => T, enabled = true) {
  const key = `${fn}:${period.from}:${period.to}`
  const [state, setState] = useState<State<T>>({ key: '', data: null, error: false })

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    createClient()
      .rpc(fn, { p_from: period.from, p_to: period.to, p_tz: browserTimeZone() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.error(`[reports] ${fn} failed:`, error)
          setState({ key, data: null, error: true })
          return
        }
        setState({ key, data: parse(data), error: false })
      })
    return () => {
      cancelled = true
    }
    // parse is a module-level function; the key carries the period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  const current = state.key === key
  return { data: current ? state.data : null, error: current && state.error, loading: !current }
}

/** Saves a CSV file in the browser. */
export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
