import type { MessageTemplate } from '@/types';
import { extractTemplateVariables } from '@/lib/whatsapp/template-validators';

/**
 * Whether a template can reopen a chat in one click: approved by Meta,
 * not an authentication template, no media header, no header variable,
 * no link button that needs a value, and at most one body variable
 * (filled with the customer's first name).
 */
export function isReopenEligible(t: Pick<MessageTemplate, 'status' | 'category' | 'header_type' | 'header_content' | 'body_text' | 'buttons'>): boolean {
  if ((t.status ?? '').toString().toUpperCase() !== 'APPROVED') return false;
  if (t.category === 'Authentication') return false;
  if (t.header_type && t.header_type !== 'text') return false;
  if (t.header_type === 'text' && /\{\{/.test(t.header_content ?? '')) return false;
  if ((t.buttons ?? []).some((b) => b.type === 'URL' && /\{\{/.test(b.url)) || (t.buttons ?? []).some((b) => b.type === 'COPY_CODE')) return false;
  return extractTemplateVariables(t.body_text).length <= 1;
}

/** Body values for a one-click reopen: the customer's first name, or "there". */
export function reopenBodyValues(t: Pick<MessageTemplate, 'body_text'>, contactName?: string | null): string[] {
  if (extractTemplateVariables(t.body_text).length === 0) return [];
  const first = (contactName ?? '').trim().split(/\s+/)[0];
  return [first || 'there'];
}
