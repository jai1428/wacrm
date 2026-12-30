import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { loadMessages } from './load-messages';
import { brandCatalogue } from '@/lib/brand';
import { LOCALE_COOKIE, resolveLocale } from './locales';
import { TIME_ZONE_COOKIE, resolveTimeZone } from '@/lib/time/zone';

export default getRequestConfig(async () => {
  // Each person's language (Settings → Your profile), else the
  // deployment default (NEXT_PUBLIC_APP_LOCALE), else English.
  let cookieLocale: string | undefined;
  let cookieZone: string | undefined;
  try {
    const jar = await cookies();
    cookieLocale = jar.get(LOCALE_COOKIE)?.value;
    cookieZone = jar.get(TIME_ZONE_COOKIE)?.value;
  } catch {
    // Outside a request (build time): use the default.
    cookieLocale = undefined;
  }
  const locale = resolveLocale(cookieLocale, process.env.NEXT_PUBLIC_APP_LOCALE);

  let messages;
  try {
    messages = await loadMessages(locale);
  } catch {
    // Fallback to English if a dictionary is unavailable.
    messages = brandCatalogue((await import(`../../messages/en.json`)).default);
  }

  return {
    locale,
    messages,
    // Each person's own time zone, reported by their browser.
    timeZone: resolveTimeZone(cookieZone),
  };
});
