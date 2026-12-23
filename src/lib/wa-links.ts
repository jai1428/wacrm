/** Digits only, without a leading +, as wa.me expects. */
export function phoneDigits(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

export function isValidWaPhone(digits: string): boolean {
  return /^[0-9]{8,15}$/.test(digits);
}

/** A click-to-chat link that opens WhatsApp with `message` typed in. */
export function waMeUrl(phone: string, message?: string | null): string {
  const digits = phoneDigits(phone);
  const text = (message ?? '').trim();
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{2,39}$/;

/** A short link name from a label: "Diwali Poster 2026" -> "diwali-poster-2026". */
export function slugify(label: string): string {
  return label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
}

/** Four random letters and digits, added to keep short links unique. */
export function randomSuffix(length = 4): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

export function suggestSlug(label: string): string {
  const base = slugify(label);
  return base.length >= 3 ? `${base}-${randomSuffix()}` : `chat-${randomSuffix(6)}`;
}

/**
 * Link-preview fetchers (WhatsApp, Facebook, Slack, search engines…)
 * open links to draw a preview. Their visits are not people clicking.
 */
export function isPreviewBot(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').toLowerCase();
  if (!ua) return true;
  return /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|curl|wget|python-requests|headless/.test(ua);
}

export type WidgetPosition = 'right' | 'left';

export interface WidgetOptions {
  phone: string;
  message: string;
  greeting: string;
  buttonText: string;
  color: string;
  position: WidgetPosition;
  /** Seconds before the greeting bubble appears; 0 shows none. */
  delay: number;
}

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The one-line code a customer pastes into their website. */
export function widgetSnippet(origin: string, o: WidgetOptions): string {
  const parts = [
    `src="${origin}/widget.js"`,
    `data-phone="${phoneDigits(o.phone)}"`,
    o.message.trim() ? `data-message="${attr(o.message.trim())}"` : '',
    o.greeting.trim() ? `data-greeting="${attr(o.greeting.trim())}"` : '',
    o.buttonText.trim() ? `data-button="${attr(o.buttonText.trim())}"` : '',
    /^#[0-9a-fA-F]{6}$/.test(o.color) ? `data-color="${o.color}"` : '',
    o.position === 'left' ? 'data-position="left"' : '',
    o.greeting.trim() ? `data-delay="${Math.max(0, Math.round(o.delay))}"` : '',
    'async',
  ].filter(Boolean);
  return `<script ${parts.join(' ')}></script>`;
}
