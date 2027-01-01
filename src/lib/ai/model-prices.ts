// Provider list prices for the models Metawox AI runs on, in US dollars per
// million tokens. Used only for the platform admin's cost estimate of
// Metawox AI use (roadmap #80). Add a model here when Metawox AI starts
// using it; unknown models show no estimate.
export const MODEL_PRICES_USD: Record<string, { input: number; output: number }> = {
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
}

/** Estimated provider cost in US dollars, or null when the model's price isn't known. */
export function estimateCostUsd(model: string | null, promptTokens: number, completionTokens: number): number | null {
  const p = model ? MODEL_PRICES_USD[model] : undefined
  if (!p) return null
  return (promptTokens * p.input + completionTokens * p.output) / 1_000_000
}
