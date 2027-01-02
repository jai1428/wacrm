/**
 * Picking a time for a scheduled broadcast. Pure, safe for the browser.
 */

/**
 * The next time a weekday (1 = Monday) and hour comes round in a time
 * zone, at least `minLeadMinutes` from now. Returned as a UTC Date.
 */
export function nextOccurrence(
  dow: number,
  hour: number,
  timeZone: string,
  now: Date = new Date(),
  minLeadMinutes = 10,
): Date {
  const earliest = now.getTime() + minLeadMinutes * 60_000
  // Walk forward hour by hour (at most 8 days) until the local weekday and hour match.
  const start = new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000)
  for (let i = 0; i < 24 * 8 + 1; i++) {
    const t = new Date(start.getTime() + i * 3_600_000)
    const local = localParts(timeZone, t)
    if (local.dow === dow && local.hour === hour && local.minute === 0 && t.getTime() >= earliest) return t
    if (local.dow === dow && local.hour === hour && local.minute !== 0) {
      // Time zones with a :30 or :45 offset: move to the top of the local hour.
      const top = new Date(t.getTime() - local.minute * 60_000)
      if (top.getTime() >= earliest) return top
    }
  }
  return new Date(earliest)
}

function localParts(timeZone: string, at: Date): { dow: number; hour: number; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at)
    const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'
    return {
      dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wd) + 1 || 1,
      hour: Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24,
      minute: Number(parts.find((p) => p.type === 'minute')?.value ?? '0'),
    }
  } catch {
    const d = at.getUTCDay()
    return { dow: d === 0 ? 7 : d, hour: at.getUTCHours(), minute: at.getUTCMinutes() }
  }
}

/** "YYYY-MM-DDTHH:mm" for a datetime-local input, in the browser's zone. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Checks a chosen time: at least 2 minutes ahead and at most 60 days. */
export function scheduleProblem(value: Date | null, now: Date = new Date()): 'missing' | 'past' | 'tooFar' | null {
  if (!value || Number.isNaN(value.getTime())) return 'missing'
  if (value.getTime() < now.getTime() + 2 * 60_000) return 'past'
  if (value.getTime() > now.getTime() + 60 * 86_400_000) return 'tooFar'
  return null
}
