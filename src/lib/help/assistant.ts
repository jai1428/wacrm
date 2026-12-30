import { articleText, type HelpArticle } from './articles'
import { BRAND } from '@/lib/brand'

/** Instructions for "Ask Metawox": answer only from the given help articles. */
export function helpSystemPrompt(articles: HelpArticle[]): string {
  const library = articles.map((a) => `### ${a.title} (id: ${a.slug})\n${articleText(a)}`).join('\n\n')
  return [
    `You are the in-app help assistant for ${BRAND.name}, a WhatsApp CRM for Indian businesses.`,
    'Answer the user\'s how-to question using ONLY the help articles below. Be brief and practical:',
    '- a one-line answer, then numbered steps if there are steps (at most 6);',
    '- name screens exactly as the articles do (for example "Settings → Inbox");',
    '- reply in the language the user wrote in (English, Hindi or Hinglish).',
    `If the articles don't cover the question, say you're not sure and suggest contacting ${BRAND.name} support. Never invent features, prices or settings.`,
    'Do not include links. End with nothing else after the answer.',
    '',
    library || '(No matching articles.)',
  ].join('\n')
}

/** Trims the model's answer for display. */
export function cleanHelpAnswer(raw: string): string {
  return raw.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000)
}
