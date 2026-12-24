import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

import { loadMessages } from './load-messages';
import { LOCALE_COOKIE, resolveLocale } from './locales';

export default getRequestConfig(async () => {
  // Each person's language (Settings → Your profile), else the
  // deployment default (NEXT_PUBLIC_APP_LOCALE), else English.
  let cookieLocale: string | undefined;
  try {
    cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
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
    messages = (await import(`../../messages/en.json`)).default;
  }

  return {
    locale,
    messages,
  };
});
