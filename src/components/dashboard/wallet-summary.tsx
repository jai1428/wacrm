'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageSquareText, Sparkles } from 'lucide-react'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { UsageBar } from '@/components/wallets/usage-bar'
import { DEFAULT_TOKENS_PER_CREDIT, formatCredits, formatMessageUnits, type WalletKind, type WalletRow } from '@/lib/wallets/levels'
import { Skeleton } from './skeleton'

interface WalletsSummaryResponse {
  wallets: Record<WalletKind, WalletRow>
  settings: { tokensPerCredit: number }
  plan?: { planBalance: number; planAllowance: number }
  internal?: boolean
}

/** The two wallets at a glance on the home screen, with a link to recharge. */
export function WalletSummary() {
  const t = useTranslations('WalletSummary')
  const [data, setData] = useState<WalletsSummaryResponse | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/wallets', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!cancelled) setData(d as WalletsSummaryResponse)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (failed) return null
  const perCredit = data?.settings.tokensPerCredit || DEFAULT_TOKENS_PER_CREDIT
  const ai = data?.wallets.ai
  const msg = data?.wallets.message
  const planLeft = data?.plan && data.plan.planAllowance > 0 ? data.plan.planBalance : 0

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        <CardAction>
          <Link href="/wallet" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            {t('recharge')}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!ai || !msg ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" aria-hidden />
                {t('ai')}
              </p>
              <p className="text-lg font-semibold tabular-nums text-foreground">{t('credits', { value: formatCredits(ai.balance, perCredit) })}</p>
              {planLeft > 0 && (
                <p className="text-xs text-muted-foreground">{t('plan', { value: formatCredits(planLeft, perCredit) })}</p>
              )}
              <UsageBar balance={ai.balance} base={ai.cycle_base} />
            </div>
            <div className="space-y-2 rounded-lg border border-border p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <MessageSquareText className="size-3.5 text-primary" aria-hidden />
                {t('message')}
              </p>
              <p className="text-lg font-semibold tabular-nums text-foreground">{formatMessageUnits(msg.balance)}</p>
              {data?.internal && <p className="text-xs text-muted-foreground">{t('team')}</p>}
              <UsageBar balance={msg.balance} base={msg.cycle_base} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
