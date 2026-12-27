// Dashboard by channel (roadmap #56): rows from the channel_report RPC.

export type DashboardChannel = 'whatsapp' | 'instagram' | 'messenger'

export interface ChannelRow {
  channel: DashboardChannel
  chats: number
  newChats: number
  messagesIn: number
  messagesOut: number
  waitingTurns: number
  answeredTurns: number
  /** Median minutes from a customer turn to the first reply; null when nothing was answered. */
  medianReplyMinutes: number | null
}

const CHANNELS: DashboardChannel[] = ['whatsapp', 'instagram', 'messenger']

type RawRow = {
  channel?: unknown
  chats?: unknown
  new_chats?: unknown
  messages_in?: unknown
  messages_out?: unknown
  waiting_turns?: unknown
  answered_turns?: unknown
  median_reply_seconds?: unknown
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Turn RPC rows into channel rows, busiest first; unknown channels are dropped. */
export function toChannelRows(raw: unknown): ChannelRow[] {
  if (!Array.isArray(raw)) return []
  const rows: ChannelRow[] = []
  for (const r of raw as RawRow[]) {
    const channel = r?.channel
    if (typeof channel !== 'string' || !CHANNELS.includes(channel as DashboardChannel)) continue
    const seconds = r.median_reply_seconds == null ? null : Number(r.median_reply_seconds)
    rows.push({
      channel: channel as DashboardChannel,
      chats: num(r.chats),
      newChats: num(r.new_chats),
      messagesIn: num(r.messages_in),
      messagesOut: num(r.messages_out),
      waitingTurns: num(r.waiting_turns),
      answeredTurns: num(r.answered_turns),
      medianReplyMinutes: seconds == null || !Number.isFinite(seconds) ? null : Math.max(0, seconds) / 60,
    })
  }
  return rows.sort((a, b) => b.chats - a.chats || CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel))
}

/** Share of customer turns that got a reply, 0–1, or null with no turns. */
export function replyRate(row: ChannelRow): number | null {
  return row.waitingTurns ? Math.min(1, row.answeredTurns / row.waitingTurns) : null
}

/** The card is worth showing once more than one channel has activity. */
export function showsChannelSplit(rows: ChannelRow[]): boolean {
  return rows.filter((r) => r.chats > 0 || r.newChats > 0).length > 1
}
