'use client';

// Tells the server this browser's time zone so dates and times render in
// local time, then re-renders once if it changed.

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { TIME_ZONE_COOKIE, cleanTimeZone } from '@/lib/time/zone';

export function TimeZoneCookie() {
  const router = useRouter();
  useEffect(() => {
    const zone = cleanTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (!zone) return;
    const current = document.cookie.split('; ').find((c) => c.startsWith(`${TIME_ZONE_COOKIE}=`))?.split('=')[1];
    if (current && decodeURIComponent(current) === zone) return;
    document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [router]);
  return null;
}
