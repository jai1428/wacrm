'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, CircleHelp } from 'lucide-react'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/hooks/use-auth'
import { createClient } from '@/lib/supabase/client'
import { CHECKLIST, checklistProgress, groupProgress, type SetupFlags } from '@/lib/onboarding/checklist'
import { cn } from '@/lib/utils'

const hideKey = (accountId: string) => `metawox:hide-get-started:${accountId}`

function readHidden(accountId: string | null): boolean {
  if (!accountId) return false
  try {
    return window.localStorage.getItem(hideKey(accountId)) === '1'
  } catch {
    return false
  }
}

/**
 * Capture → Nurture → Convert setup checklist on the home screen. Shows
 * until every step is done or someone hides it (per browser).
 * `always` keeps it visible (a brand-new workspace).
 */
export function GetStartedCard({ always = false }: { always?: boolean }) {
  const { accountId } = useAuth()
  const t = useTranslations('GetStarted')
  const [flags, setFlags] = useState<SetupFlags | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads a per-browser preference once the workspace is known
    setHidden(readHidden(accountId))
    let cancelled = false
    createClient()
      .rpc('setup_progress')
      .then(({ data }) => {
        if (!cancelled) setFlags((data ?? {}) as SetupFlags)
      })
    return () => {
      cancelled = true
    }
  }, [accountId])

  if (!flags) return null
  const progress = checklistProgress(flags)
  if (progress.complete || (hidden && !always)) return null

  function hide() {
    if (!accountId) return
    try {
      window.localStorage.setItem(hideKey(accountId), '1')
    } catch {
      /* private mode: hide for this visit only */
    }
    setHidden(true)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>
          {t('progress', { done: progress.done, total: progress.total })}{' '}
          {progress.next ? t('next', { step: t(`steps.${progress.next.id}.title`) }) : ''}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          <Link href="/help" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            <CircleHelp className="size-4" />
            {t('help')}
          </Link>
          {!always && (
            <button type="button" onClick={hide} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {t('hide')}
            </button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          aria-label={t('progressLabel', { done: progress.done, total: progress.total })}
        >
          <div className="h-full rounded-full bg-status-good" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {CHECKLIST.map((group) => {
            const gp = groupProgress(group, flags)
            return (
              <section key={group.id} aria-labelledby={`gs-${group.id}`} className="rounded-lg border border-border p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h3 id={`gs-${group.id}`} className="text-sm font-semibold text-foreground">
                    {t(`groups.${group.id}.title`)}
                  </h3>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {gp.done}/{gp.total}
                  </span>
                </div>
                <p className="mb-2 text-xs text-muted-foreground">{t(`groups.${group.id}.summary`)}</p>
                <ol className="space-y-2">
                  {group.steps.map((s) => {
                    const done = Boolean(flags[s.id])
                    const isNext = progress.next?.id === s.id
                    return (
                      <li key={s.id} className="flex items-start gap-2.5">
                        <span
                          className={cn(
                            'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                            done ? 'border-status-good bg-status-good text-white' : 'border-border',
                          )}
                        >
                          {done && <Check className="size-3" aria-hidden />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={cn('text-sm', done ? 'text-muted-foreground line-through' : 'text-foreground')}>
                            {t(`steps.${s.id}.title`)}
                            <span className="sr-only">{done ? t('done') : t('todo')}</span>
                          </p>
                          {!done && (
                            <>
                              <p className="text-xs text-muted-foreground">{t(`steps.${s.id}.why`)}</p>
                              <div className="mt-1.5 flex items-center gap-3">
                                <Link
                                  href={s.href}
                                  className={buttonVariants({ variant: isNext ? 'default' : 'outline', size: 'sm' })}
                                >
                                  {t(`steps.${s.id}.action`)}
                                </Link>
                                <Link href={`/help/${s.help}`} className="text-xs text-muted-foreground hover:text-foreground hover:underline">
                                  {t('howItWorks')}
                                </Link>
                              </div>
                            </>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
