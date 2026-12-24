import { bn, enUS, es, gu, hi, kn, ko, ptBR, ta, te } from 'date-fns/locale';
import type { Locale } from 'date-fns';

const dateLocales: Record<string, Locale> = { en: enUS, hi, bn, ta, te, gu, kn, pt: ptBR, es, ko };

/** Match date-fns labels to the app catalogue, including Brazilian Portuguese. */
export function getDateLocale(locale: string): Locale {
  return dateLocales[locale] ?? enUS;
}
