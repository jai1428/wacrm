'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

import { useAuth } from '@/hooks/use-auth'
import { QUOTE_COLUMNS, parseQuote, parseSettings, type Quote, type QuoteSettings, type TaxRow } from '@/lib/quotes/quotes'
import { createClient } from '@/lib/supabase/client'

/** The workspace's quotations, newest first (RLS: everyone in the workspace can read them). */
export function useQuotes() {
  const { accountId } = useAuth()
  const [quotes, setQuotes] = useState<Quote[] | null>(null)
  const [error, setError] = useState(false)
  const load = useCallback(async () => {
    if (!accountId) return
    const { data, error: e } = await createClient()
      .from('quotations')
      .select(`${QUOTE_COLUMNS}, contact:contacts(name, phone)`)
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (e) {
      setError(true)
      return
    }
    setError(false)
    setQuotes(((data ?? []) as unknown[]).map(parseQuote).filter((q): q is Quote => !!q))
  }, [accountId])
  useEffect(() => {
    const id = setTimeout(() => void load(), 0)
    return () => clearTimeout(id)
  }, [load])
  return { quotes, error, reload: load }
}

export function useQuoteSettings() {
  const { accountId } = useAuth()
  const [settings, setSettings] = useState<QuoteSettings | null>(null)
  useEffect(() => {
    if (!accountId) return
    let live = true
    void createClient()
      .from('quote_settings')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (live) setSettings(parseSettings(data))
      })
    return () => {
      live = false
    }
  }, [accountId])
  return { settings, setSettings }
}

/** "GST 18%", "CGST 9%"… in the person's language. */
export function useTaxLabel() {
  const t = useTranslations('Quotes.tax')
  return (row: Pick<TaxRow, 'kind' | 'rate'>) => t(row.kind, { rate: row.rate })
}
