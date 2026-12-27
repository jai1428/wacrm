'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { InstagramGlyph, MessengerGlyph } from '@/components/inbox/channel-badge'
import { createClient } from '@/lib/supabase/client'
import { browserTimeZone } from '@/lib/dashboard/overview'
import { replyRate, showsChannelSplit, toChannelRows, type ChannelRow, type DashboardChannel } from '@/lib/dashboard/channels'
import { Skeleton } from './skeleton'
import { useFormatDuration } from './use-format-duration'

function ChannelMark({ channel }: { channel: DashboardChannel }) {
  if (channel === 'instagram') return <InstagramGlyph className="h-4 w-4 text-[#d62976]" />
  if (channel === 'messenger') return <MessengerGlyph className="h-4 w-4 text-[#0866ff]" />
  return <MessageCircle className="h-4 w-4 text-[#25D366]" aria-hidden />
}

/**
 * Chats, messages and reply times split by WhatsApp, Instagram and
 * Messenger. Hidden until more than one channel has chats.
 */
export function ChannelsCard({ days }: { days: number }) {
  const t = useTranslations('ChannelsCard')
  const formatDuration = useFormatDuration()
  const [result, setResult] = useState<{ days: number; rows: ChannelRow[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .rpc('channel_report', { p_days: days, p_tz: browserTimeZone() })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[dashboard] channel report failed:', error)
        setResult({ days, rows: toChannelRows(data) })
      })
    return () => {
      cancelled = true
    }
  }, [days])

  const rows = result?.days === days ? result.rows : null
  if (rows && !showsChannelSplit(rows)) return null
  const totalChats = rows?.reduce((sum, r) => sum + r.chats, 0) ?? 0

  return (
    <div className="lg:col-span-2">
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description', { days })}</CardDescription>
          <CardAction>
            <Link href="/inbox" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {t('inbox')}
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent>
          {!rows ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="-mx-1 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="px-1 pb-2 font-medium">{t('colChannel')}</th>
                    <th className="px-1 pb-2 text-right font-medium">{t('colChats')}</th>
                    <th className="px-1 pb-2 text-right font-medium">{t('colNew')}</th>
                    <th className="px-1 pb-2 text-right font-medium">{t('colMessages')}</th>
                    <th className="px-1 pb-2 text-right font-medium" title={t('repliedHelp')}>
                      {t('colReplied')}
                    </th>
                    <th className="px-1 pb-2 text-right font-medium" title={t('replyTimeHelp')}>
                      {t('colReplyTime')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const share = totalChats ? r.chats / totalChats : 0
                    const rate = replyRate(r)
                    return (
                      <tr key={r.channel} className="border-t border-border align-middle">
                        <td className="px-1 py-2.5">
                          <div className="flex items-center gap-2">
                            <ChannelMark channel={r.channel} />
                            <span className="font-medium text-foreground">{t(`channel.${r.channel}`)}</span>
                          </div>
                          <div className="mt-1.5 h-1 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(share * 100, share ? 3 : 0)}%` }} />
                          </div>
                        </td>
                        <td className="px-1 py-2.5 text-right tabular-nums">
                          {r.chats}
                          {totalChats > 0 && <span className="ml-1 text-xs text-muted-foreground">{Math.round(share * 100)}%</span>}
                        </td>
                        <td className="px-1 py-2.5 text-right tabular-nums">{r.newChats}</td>
                        <td className="px-1 py-2.5 text-right tabular-nums">
                          {r.messagesIn}
                          <span className="text-muted-foreground"> / </span>
                          {r.messagesOut}
                        </td>
                        <td className="px-1 py-2.5 text-right tabular-nums">
                          {rate == null ? <span className="text-muted-foreground">{t('none')}</span> : `${Math.round(rate * 100)}%`}
                        </td>
                        <td className="px-1 py-2.5 text-right tabular-nums">
                          {r.medianReplyMinutes == null ? (
                            <span className="text-muted-foreground">{t('none')}</span>
                          ) : (
                            formatDuration(r.medianReplyMinutes)
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="mt-3 px-1 text-xs text-muted-foreground">{t('footnote')}</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
