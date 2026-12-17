import { logger } from "../../utils/logger";
import { estimateCostUsd, estimateTokens } from "./pricing";
import type {
  ChatMessage,
  LlmAdapter,
  LlmCompletionOptions,
  LlmCompletionResult,
  LlmProviderName,
} from "./types";

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 250;

class RetryableHttpError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "RetryableHttpError";
    this.status = status;
  }
}

function isRetryableError(err: unknown): boolean {
  if (err instanceof RetryableHttpError) {
    return err.status === 408 || err.status === 429 || err.status >= 500;
  }
  if (err instanceof Error) {
    return err.name === "AbortError" || /timeout|network|fetch failed|econnreset|econnrefused/i.test(err.message);
  }
  return false;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; retries?: number; retryBaseDelayMs?: number; provider: LlmProviderName }
): Promise<Response> {
  const timeoutMs = Math.max(200, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const retries = Math.max(0, options.retries ?? DEFAULT_RETRIES);
  const baseDelay = Math.max(5, options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_MS);

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        const err = new RetryableHttpError(
          `${options.provider} HTTP ${response.status}: ${errBody.slice(0, 200)}`,
          response.status
        );
        if (attempt < retries && isRetryableError(err)) {
          const delay = baseDelay * 2 ** attempt;
          logger.warn(
            { provider: options.provider, status: response.status, attempt: attempt + 1, delayMs: delay },
            "LLM provider transient HTTP error; retrying with backoff"
          );
          await sleep(delay);
          continue;
        }
        throw err;
      }
      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries && isRetryableError(err)) {
        const delay = baseDelay * 2 ** attempt;
        logger.warn(
          { provider: options.provider, err, attempt: attempt + 1, delayMs: delay },
          "LLM provider call failed; retrying with backoff"
        );
        await sleep(delay);
        continue;
      }
      throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${options.provider} request failed`);
}

function buildResult(params: {
  text: string;
  provider: LlmProviderName;
  model: string;
  promptText: string;
  promptTokens?: number;
  completionTokens?: number;
  startedAt: number;
}): LlmCompletionResult {
  const promptTokens = params.promptTokens ?? estimateTokens(params.promptText);
  const completionTokens = params.completionTokens ?? estimateTokens(params.text);
  const totalTokens = promptTokens + completionTokens;
  const estimatedCostUsd = estimateCostUsd(params.provider, params.model, promptTokens, completionTokens);
  const latencyMs = Math.max(1, Date.now() - params.startedAt);

  logger.info(
    {
      event: "llm_completion",
      provider: params.provider,
      model: params.model,
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd,
      latencyMs,
    },
    "LLM completion finished"
  );

  return {
    text: params.text,
    provider: params.provider,
    model: params.model,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCostUsd,
    },
    latencyMs,
    fallbackUsed: false,
  };
}

async function* iterateSseLines(response: Response): AsyncGenerator<string, void, void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        yield line;
      }
    }
    if (buffer.trim()) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

function flattenMessagesText(systemPrompt: string | undefined, messages: ChatMessage[]): string {
  return [systemPrompt || "", ...messages.map((m) => m.content)].join("\n");
}

// ===============================
// 1. OPENAI ADAPTER
// ===============================

export class OpenAiAdapter implements LlmAdapter {
  public readonly name: LlmProviderName = "openai";
  public readonly isExternal = true;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly embeddingModel: string;

  constructor(config: { apiKey: string; model?: string; baseUrl?: string; embeddingModel?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model || "gpt-4o-mini";
    this.baseUrl = (config.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
    this.embeddingModel = config.embeddingModel || "text-embedding-3-small";
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async complete(options: LlmCompletionOptions): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const msgs: ChatMessage[] = options.systemPrompt
      ? [{ role: "system", content: options.systemPrompt }, ...options.messages]
      : options.messages;

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: msgs,
          max_tokens: options.maxTokens ?? 500,
          temperature: options.temperature ?? 0.3,
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = String(data.choices?.[0]?.message?.content || "").trim();
    return buildResult({
      text,
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens,
      startedAt,
    });
  }

  public async *stream(options: LlmCompletionOptions): AsyncGenerator<string, LlmCompletionResult, void> {
    const startedAt = Date.now();
    const msgs: ChatMessage[] = options.systemPrompt
      ? [{ role: "system", content: options.systemPrompt }, ...options.messages]
      : options.messages;

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: msgs,
          max_tokens: options.maxTokens ?? 500,
          temperature: options.temperature ?? 0.3,
          stream: true,
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    let fullText = "";
    for await (const line of iterateSseLines(response)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const token = parsed.choices?.[0]?.delta?.content || "";
        if (token) {
          fullText += token;
          yield token;
        }
      } catch {
        // Ignore partial non-JSON SSE keepalive lines
      }
    }

    return buildResult({
      text: fullText.trim(),
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      startedAt,
    });
  }

  public async embed(texts: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<number[][]> {
    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/embeddings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.embeddingModel,
          input: texts,
        }),
      },
      { timeoutMs, retries: 1, provider: this.name }
    );
    const data = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
    return (data.data || []).map((item) => item.embedding || []);
  }
}

// ===============================
// 2. ANTHROPIC CLAUDE ADAPTER
// ===============================

export class AnthropicAdapter implements LlmAdapter {
  public readonly name: LlmProviderName = "anthropic";
  public readonly isExternal = true;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: { apiKey: string; model?: string; baseUrl?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model || "claude-3-5-haiku-latest";
    this.baseUrl = (config.baseUrl || "https://api.anthropic.com/v1").replace(/\/+$/, "");
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  public async complete(options: LlmCompletionOptions): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const nonSystem = options.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role, content: m.content }));

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: this.model,
          system: options.systemPrompt || undefined,
          messages: nonSystem,
          max_tokens: options.maxTokens ?? 500,
          temperature: options.temperature ?? 0.3,
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content || [])
      .filter((c) => c.type === "text" && c.text)
      .map((c) => c.text)
      .join("")
      .trim();

    return buildResult({
      text,
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      promptTokens: data.usage?.input_tokens,
      completionTokens: data.usage?.output_tokens,
      startedAt,
    });
  }

  public async *stream(options: LlmCompletionOptions): AsyncGenerator<string, LlmCompletionResult, void> {
    const startedAt = Date.now();
    const nonSystem = options.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role, content: m.content }));

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: this.model,
          system: options.systemPrompt || undefined,
          messages: nonSystem,
          max_tokens: options.maxTokens ?? 500,
          temperature: options.temperature ?? 0.3,
          stream: true,
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    let fullText = "";
    for await (const line of iterateSseLines(response)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload) as {
          type?: string;
          delta?: { type?: string; text?: string };
        };
        if (parsed.type === "content_block_delta" && parsed.delta?.text) {
          fullText += parsed.delta.text;
          yield parsed.delta.text;
        }
      } catch {
        // Ignore non-JSON SSE control lines
      }
    }

    return buildResult({
      text: fullText.trim(),
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      startedAt,
    });
  }

  public async embed(_texts: string[]): Promise<number[][]> {
    throw new Error("Anthropic does not provide a native embeddings endpoint; using local embeddings.");
  }
}

// ===============================
// 3. GOOGLE GEMINI ADAPTER
// ===============================

export class GeminiAdapter implements LlmAdapter {
  public readonly name: LlmProviderName = "gemini";
  public readonly isExternal = true;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly embeddingModel: string;

  constructor(config: { apiKey: string; model?: string; baseUrl?: string; embeddingModel?: string }) {
    this.apiKey = config.apiKey;
    this.model = config.model || "gemini-2.0-flash";
    this.baseUrl = (config.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
    this.embeddingModel = config.embeddingModel || "text-embedding-004";
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  private buildBody(options: LlmCompletionOptions): Record<string, unknown> {
    const contents = options.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));
    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        maxOutputTokens: options.maxTokens ?? 500,
        temperature: options.temperature ?? 0.3,
      },
    };
    if (options.systemPrompt) {
      body.systemInstruction = { parts: [{ text: options.systemPrompt }] };
    }
    return body;
  }

  public async complete(options: LlmCompletionOptions): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const response = await fetchWithTimeoutAndRetry(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(this.buildBody(options)),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || "")
      .join("")
      .trim();

    return buildResult({
      text,
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      promptTokens: data.usageMetadata?.promptTokenCount,
      completionTokens: data.usageMetadata?.candidatesTokenCount,
      startedAt,
    });
  }

  public async *stream(options: LlmCompletionOptions): AsyncGenerator<string, LlmCompletionResult, void> {
    const startedAt = Date.now();
    const url = `${this.baseUrl}/models/${encodeURIComponent(this.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(this.apiKey)}`;
    const response = await fetchWithTimeoutAndRetry(
      url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(this.buildBody(options)),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    let fullText = "";
    for await (const line of iterateSseLines(response)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const token = (parsed.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
        if (token) {
          fullText += token;
          yield token;
        }
      } catch {
        // Ignore partial chunk errors
      }
    }

    return buildResult({
      text: fullText.trim(),
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      startedAt,
    });
  }

  public async embed(texts: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<number[][]> {
    const vectors: number[][] = [];
    for (const text of texts) {
      const url = `${this.baseUrl}/models/${encodeURIComponent(this.embeddingModel)}:embedContent?key=${encodeURIComponent(this.apiKey)}`;
      const response = await fetchWithTimeoutAndRetry(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: { parts: [{ text }] } }),
        },
        { timeoutMs, retries: 1, provider: this.name }
      );
      const data = (await response.json()) as { embedding?: { values?: number[] } };
      vectors.push(data.embedding?.values || []);
    }
    return vectors;
  }
}

// ===============================
// 4. LOCAL OLLAMA ADAPTER
// ===============================

export class OllamaAdapter implements LlmAdapter {
  public readonly name: LlmProviderName = "ollama";
  public readonly isExternal = false;
  public readonly model: string;
  private readonly baseUrl: string;
  private readonly embeddingModel: string;

  constructor(config: { baseUrl?: string; model?: string; embeddingModel?: string }) {
    this.baseUrl = (config.baseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
    this.model = config.model || "llama3.2";
    this.embeddingModel = config.embeddingModel || "nomic-embed-text";
  }

  public isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  public async complete(options: LlmCompletionOptions): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const msgs: ChatMessage[] = options.systemPrompt
      ? [{ role: "system", content: options.systemPrompt }, ...options.messages]
      : options.messages;

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          messages: msgs,
          stream: false,
          options: { temperature: options.temperature ?? 0.3 },
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    const data = (await response.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const text = String(data.message?.content || "").trim();
    return buildResult({
      text,
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      promptTokens: data.prompt_eval_count,
      completionTokens: data.eval_count,
      startedAt,
    });
  }

  public async *stream(options: LlmCompletionOptions): AsyncGenerator<string, LlmCompletionResult, void> {
    const startedAt = Date.now();
    const msgs: ChatMessage[] = options.systemPrompt
      ? [{ role: "system", content: options.systemPrompt }, ...options.messages]
      : options.messages;

    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          messages: msgs,
          stream: true,
          options: { temperature: options.temperature ?? 0.3 },
        }),
      },
      {
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryBaseDelayMs: options.retryBaseDelayMs,
        provider: this.name,
      }
    );

    let fullText = "";
    for await (const line of iterateSseLines(response)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as { message?: { content?: string } };
        const token = parsed.message?.content || "";
        if (token) {
          fullText += token;
          yield token;
        }
      } catch {
        // Ignore incomplete NDJSON line
      }
    }

    return buildResult({
      text: fullText.trim(),
      provider: this.name,
      model: this.model,
      promptText: flattenMessagesText(options.systemPrompt, options.messages),
      startedAt,
    });
  }

  public async embed(texts: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<number[][]> {
    const response = await fetchWithTimeoutAndRetry(
      `${this.baseUrl}/api/embed`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.embeddingModel, input: texts }),
      },
      { timeoutMs, retries: 1, provider: this.name }
    );
    const data = (await response.json()) as { embeddings?: number[][] };
    return data.embeddings || [];
  }
}
