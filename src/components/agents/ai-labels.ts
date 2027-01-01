import { AI_FEATURES } from '@/lib/ai/controls';

type T = (key: string, values?: Record<string, string | number>) => string;

const CHANNELS = ['whatsapp', 'instagram', 'messenger', 'facebook', 'web_chat', 'whatsapp_call', 'none'];

/** Name of an AI tool (ai_usage_log.mode) in the AiControls namespace. */
export function aiFeatureLabel(t: T, feature: string): string {
  return (AI_FEATURES as readonly string[]).includes(feature) ? t(`feature.${feature}`) : feature;
}

export function aiChannelLabel(t: T, channel: string | null): string {
  const c = channel ?? 'none';
  return CHANNELS.includes(c) ? t(`channel.${c}`) : c;
}

/** Tokens to AI credits. */
export function toCredits(tokens: number, perCredit: number): number {
  return perCredit > 0 ? tokens / perCredit : 0;
}
