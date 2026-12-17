import { logger } from "../../utils/logger";
import { AnthropicAdapter, GeminiAdapter, OllamaAdapter, OpenAiAdapter } from "./adapters";
import { evaluateInputGuardrails, validateLlmOutput } from "./guardrails";
import { maskPii } from "./piiMasker";
import { estimateTokens } from "./pricing";
import type {
  ChatMessage,
  LlmAdapter,
  LlmCompletionResult,
  LlmEnvConfig,
  LlmProviderName,
} from "./types";

export * from "./types";
export * from "./pricing";
export * from "./piiMasker";
export * from "./guardrails";
export { OpenAiAdapter, AnthropicAdapter, GeminiAdapter, OllamaAdapter };

const VALID_PROVIDERS = new Set<LlmProviderName>(["openai", "anthropic", "gemini", "ollama", "local"]);

export function getLlmConfigFromEnv(): LlmEnvConfig {
  const rawProvider = String(process.env.LLM_PROVIDER || "local").trim().toLowerCase() as LlmProviderName;
  const provider: LlmProviderName = VALID_PROVIDERS.has(rawProvider) ? rawProvider : "local";

  const defaultModels: Record<LlmProviderName, string> = {
    openai: "gpt-4o-mini",
    anthropic: "claude-3-5-haiku-latest",
    gemini: "gemini-2.0-flash",
    ollama: "llama3.2",
    local: "cms-nlp-engine-v4",
  };

  return {
    provider,
    model: String(process.env.LLM_MODEL || "").trim() || defaultModels[provider],
    timeoutMs: Math.max(500, Number(process.env.LLM_TIMEOUT_MS || 12_000)),
    maxRetries: Math.max(0, Math.min(5, Number(process.env.LLM_MAX_RETRIES ?? 2))),
    retryBaseDelayMs: Math.max(5, Number(process.env.LLM_RETRY_BASE_MS ?? 200)),
    openaiApiKey: String(process.env.OPENAI_API_KEY || "").trim(),
    anthropicApiKey: String(process.env.ANTHROPIC_API_KEY || "").trim(),
    geminiApiKey: String(process.env.GEMINI_API_KEY || "").trim(),
    ollamaBaseUrl: String(process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").trim(),
    embeddingModel: String(process.env.LLM_EMBEDDING_MODEL || "").trim(),
  };
}

export function createLlmAdapter(providerOverride?: LlmProviderName): LlmAdapter | null {
  const cfg = getLlmConfigFromEnv();
  const selected = providerOverride || cfg.provider;
  if (selected === "local") return null;
  if (selected === "openai") {
    return new OpenAiAdapter({
      apiKey: cfg.openaiApiKey,
      model: cfg.model,
      baseUrl: process.env.OPENAI_BASE_URL || undefined,
      embeddingModel: cfg.embeddingModel || undefined,
    });
  }
  if (selected === "anthropic") {
    return new AnthropicAdapter({
      apiKey: cfg.anthropicApiKey,
      model: cfg.model,
      baseUrl: process.env.ANTHROPIC_BASE_URL || undefined,
    });
  }
  if (selected === "gemini") {
    return new GeminiAdapter({
      apiKey: cfg.geminiApiKey,
      model: cfg.model,
      baseUrl: process.env.GEMINI_BASE_URL || undefined,
      embeddingModel: cfg.embeddingModel || undefined,
    });
  }
  if (selected === "ollama") {
    return new OllamaAdapter({
      baseUrl: cfg.ollamaBaseUrl,
      model: cfg.model,
      embeddingModel: cfg.embeddingModel || undefined,
    });
  }
  return null;
}

export interface GenerateWithFallbackParams {
  messages: ChatMessage[];
  systemPrompt: string;
  allowExternalAi: boolean;
  piiMaskingEnabled?: boolean;
  knownNames?: string[];
  maxTokens?: number;
  temperature?: number;
  providerOverride?: LlmProviderName;
  fallbackFn: () => string;
  scrubOutputPii?: boolean;
  skipInputGuardrails?: boolean;
}

function buildFallbackResult(
  text: string,
  reason: string,
  piiMaskedCount: number,
  startedAt: number
): LlmCompletionResult {
  const safeOut = validateLlmOutput(text, { scrubPii: false });
  return {
    text: safeOut.text,
    provider: "local",
    model: "cms-nlp-engine-v4",
    usage: {
      promptTokens: 0,
      completionTokens: estimateTokens(safeOut.text),
      totalTokens: estimateTokens(safeOut.text),
      estimatedCostUsd: 0,
    },
    latencyMs: Math.max(1, Date.now() - startedAt),
    fallbackUsed: true,
    fallbackReason: reason,
    piiMaskedCount,
  };
}

function maskMessagesForProvider(
  messages: ChatMessage[],
  shouldMask: boolean,
  knownNames?: string[]
): { messages: ChatMessage[]; piiMaskedCount: number } {
  if (!shouldMask) {
    return { messages, piiMaskedCount: 0 };
  }
  let totalMasked = 0;
  const masked = messages.map((m) => {
    const res = maskPii(m.content, { knownNames });
    totalMasked += res.piiCount;
    return { ...m, content: res.maskedText };
  });
  return { messages: masked, piiMaskedCount: totalMasked };
}

export async function generateWithFallback(
  params: GenerateWithFallbackParams
): Promise<LlmCompletionResult> {
  const startedAt = Date.now();
  const lastUserMsg = [...params.messages].reverse().find((m) => m.role === "user")?.content || "";
  if (!params.skipInputGuardrails) {
    const inputCheck = evaluateInputGuardrails(lastUserMsg);
    if (inputCheck.blocked) {
      logger.warn(
        { event: "llm_guardrail_block", matchedRules: inputCheck.matchedRules, riskScore: inputCheck.riskScore },
        "Blocked adversarial prompt-injection attempt"
      );
      return {
        text: inputCheck.refusalMessage || "Request blocked by campus AI safety guardrails.",
        provider: "local",
        model: "cms-guardrails-v4",
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
        latencyMs: Math.max(1, Date.now() - startedAt),
        fallbackUsed: true,
        fallbackReason: "guardrail_blocked",
        guardrailBlocked: true,
      };
    }
  }

  const cfg = getLlmConfigFromEnv();
  const adapter = createLlmAdapter(params.providerOverride);
  if (!adapter) {
    return buildFallbackResult(params.fallbackFn(), "local_provider_selected", 0, startedAt);
  }
  if (adapter.isExternal && !params.allowExternalAi) {
    return buildFallbackResult(params.fallbackFn(), "external_ai_disabled_by_admin", 0, startedAt);
  }
  if (!adapter.isConfigured()) {
    return buildFallbackResult(params.fallbackFn(), "provider_not_configured", 0, startedAt);
  }

  const shouldMask = adapter.isExternal || params.piiMaskingEnabled !== false;
  const { messages: preparedMessages, piiMaskedCount } = maskMessagesForProvider(
    params.messages,
    shouldMask,
    params.knownNames
  );

  try {
    const result = await adapter.complete({
      messages: preparedMessages,
      systemPrompt: params.systemPrompt,
      maxTokens: params.maxTokens,
      temperature: params.temperature,
      timeoutMs: cfg.timeoutMs,
      retries: cfg.maxRetries,
      retryBaseDelayMs: cfg.retryBaseDelayMs,
    });
    const validated = validateLlmOutput(result.text, { scrubPii: params.scrubOutputPii ?? true });
    return {
      ...result,
      text: validated.text,
      piiMaskedCount,
      guardrailBlocked: validated.violations.includes("system_prompt_leakage"),
    };
  } catch (err) {
    logger.warn(
      { event: "llm_fallback", provider: adapter.name, err },
      "LLM provider unavailable; falling back to local nlpEngine"
    );
    return buildFallbackResult(
      params.fallbackFn(),
      err instanceof Error ? err.message : "provider_error",
      piiMaskedCount,
      startedAt
    );
  }
}

export async function* streamWithFallback(
  params: GenerateWithFallbackParams
): AsyncGenerator<string, LlmCompletionResult, void> {
  const startedAt = Date.now();
  const lastUserMsg = [...params.messages].reverse().find((m) => m.role === "user")?.content || "";
  if (!params.skipInputGuardrails) {
    const inputCheck = evaluateInputGuardrails(lastUserMsg);
    if (inputCheck.blocked) {
      const refusal = inputCheck.refusalMessage || "Request blocked by campus AI safety guardrails.";
      yield refusal;
      return {
        text: refusal,
        provider: "local",
        model: "cms-guardrails-v4",
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
        latencyMs: Math.max(1, Date.now() - startedAt),
        fallbackUsed: true,
        fallbackReason: "guardrail_blocked",
        guardrailBlocked: true,
      };
    }
  }

  const cfg = getLlmConfigFromEnv();
  const adapter = createLlmAdapter(params.providerOverride);

  const emitChunkedFallback = function* (reason: string, piiMaskedCount: number): Generator<string, LlmCompletionResult, void> {
    const fallback = buildFallbackResult(params.fallbackFn(), reason, piiMaskedCount, startedAt);
    const words = fallback.text.split(/(\s+)/).filter(Boolean);
    for (let i = 0; i < words.length; i += 3) {
      yield words.slice(i, i + 3).join("");
    }
    return fallback;
  };

  if (!adapter) {
    return yield* emitChunkedFallback("local_provider_selected", 0);
  }
  if (adapter.isExternal && !params.allowExternalAi) {
    return yield* emitChunkedFallback("external_ai_disabled_by_admin", 0);
  }
  if (!adapter.isConfigured()) {
    return yield* emitChunkedFallback("provider_not_configured", 0);
  }

  const shouldMask = adapter.isExternal || params.piiMaskingEnabled !== false;
  const { messages: preparedMessages, piiMaskedCount } = maskMessagesForProvider(
    params.messages,
    shouldMask,
    params.knownNames
  );

  try {
    const gen = adapter.stream({
      messages: preparedMessages,
      systemPrompt: params.systemPrompt,
      maxTokens: params.maxTokens,
      temperature: params.temperature,
      timeoutMs: cfg.timeoutMs,
      retries: cfg.maxRetries,
      retryBaseDelayMs: cfg.retryBaseDelayMs,
    });
    let streamed = "";
    while (true) {
      const next = await gen.next();
      if (next.done) {
        const finalRes = next.value;
        const validated = validateLlmOutput(finalRes.text || streamed, {
          scrubPii: params.scrubOutputPii ?? true,
        });
        return {
          ...finalRes,
          text: validated.text,
          piiMaskedCount,
          guardrailBlocked: validated.violations.includes("system_prompt_leakage"),
        };
      }
      if (next.value) {
        streamed += next.value;
        yield next.value;
      }
    }
  } catch (err) {
    logger.warn(
      { event: "llm_stream_fallback", provider: adapter.name, err },
      "LLM stream failed; falling back to local nlpEngine"
    );
    return yield* emitChunkedFallback(
      err instanceof Error ? err.message : "provider_stream_error",
      piiMaskedCount
    );
  }
}
