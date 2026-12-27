// Times in the app are shown in each person's own time zone. The browser
// reports it in a cookie (see TimeZoneCookie); the server reads it when
// rendering. Until the browser has reported one, India time is used.

export const TIME_ZONE_COOKIE = 'mw_tz'
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata'

/** A valid IANA time zone name, or null. */
export function cleanTimeZone(value: string | null | undefined): string | null {
  if (!value || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return value
  } catch {
    return null
  }
}

export function resolveTimeZone(cookieValue: string | null | undefined): string {
  return cleanTimeZone(cookieValue) ?? DEFAULT_TIME_ZONE
}
