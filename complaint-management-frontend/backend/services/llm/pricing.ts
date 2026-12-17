import type { LlmProviderName } from "./types";

interface TokenPricePerMillion {
  inputUsd: number;
  outputUsd: number;
}

const MODEL_PRICING: Record<string, TokenPricePerMillion> = {
  // OpenAI
  "gpt-4o-mini": { inputUsd: 0.15, outputUsd: 0.6 },
  "gpt-4o": { inputUsd: 2.5, outputUsd: 10.0 },
  "gpt-4.1-mini": { inputUsd: 0.4, outputUsd: 1.6 },
  // Anthropic Claude
  "claude-3-5-haiku-latest": { inputUsd: 0.8, outputUsd: 4.0 },
  "claude-3-5-sonnet-latest": { inputUsd: 3.0, outputUsd: 15.0 },
  "claude-sonnet-4-20250514": { inputUsd: 3.0, outputUsd: 15.0 },
  // Google Gemini
  "gemini-2.0-flash": { inputUsd: 0.1, outputUsd: 0.4 },
  "gemini-2.5-flash": { inputUsd: 0.15, outputUsd: 0.6 },
  "gemini-2.5-pro": { inputUsd: 1.25, outputUsd: 5.0 },
};

const PROVIDER_FALLBACK_PRICING: Record<LlmProviderName, TokenPricePerMillion> = {
  openai: { inputUsd: 0.15, outputUsd: 0.6 },
  anthropic: { inputUsd: 0.8, outputUsd: 4.0 },
  gemini: { inputUsd: 0.1, outputUsd: 0.4 },
  ollama: { inputUsd: 0, outputUsd: 0 },
  local: { inputUsd: 0, outputUsd: 0 },
};

export function estimateTokens(text: string): number {
  const cleaned = String(text || "");
  if (!cleaned) return 0;
  return Math.max(1, Math.ceil(cleaned.length / 4));
}

export function estimateCostUsd(
  provider: LlmProviderName,
  model: string,
  promptTokens: number,
  completionTokens: number
): number {
  if (provider === "ollama" || provider === "local") return 0;
  const price = MODEL_PRICING[model] || PROVIDER_FALLBACK_PRICING[provider];
  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * price.inputUsd;
  const outputCost = (Math.max(0, completionTokens) / 1_000_000) * price.outputUsd;
  return Number((inputCost + outputCost).toFixed(6));
}
