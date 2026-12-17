export type LlmProviderName = "openai" | "anthropic" | "gemini" | "ollama" | "local";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmCompletionOptions {
  messages: ChatMessage[];
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  retries?: number;
  retryBaseDelayMs?: number;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface LlmCompletionResult {
  text: string;
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
  fallbackUsed: boolean;
  fallbackReason?: string;
  piiMaskedCount?: number;
  guardrailBlocked?: boolean;
}

export interface LlmAdapter {
  readonly name: LlmProviderName;
  readonly model: string;
  readonly isExternal: boolean;
  isConfigured(): boolean;
  complete(options: LlmCompletionOptions): Promise<LlmCompletionResult>;
  stream(options: LlmCompletionOptions): AsyncGenerator<string, LlmCompletionResult, void>;
  embed(texts: string[], timeoutMs?: number): Promise<number[][]>;
}

export interface LlmEnvConfig {
  provider: LlmProviderName;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  openaiApiKey: string;
  anthropicApiKey: string;
  geminiApiKey: string;
  ollamaBaseUrl: string;
  embeddingModel: string;
}
