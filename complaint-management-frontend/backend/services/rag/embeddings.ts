import { createLlmAdapter } from "../llm";

export const LOCAL_EMBEDDING_DIM = 128;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "have", "has", "are", "was", "were",
  "been", "will", "your", "our", "can", "not", "but", "you", "all", "any", "into", "about",
  "please", "help", "what", "how", "when", "where", "who", "why", "does", "did", "could",
]);

function fnv1aHash(token: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tokenizeForRag(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function computeLocalEmbedding(text: string, dims = LOCAL_EMBEDDING_DIM): number[] {
  const vec = new Float64Array(dims);
  const tokens = tokenizeForRag(text);

  const addFeature = (feature: string, weight: number): void => {
    const h = fnv1aHash(feature);
    const idx = h % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    addFeature(`w:${tok}`, 2.0);
    // Stem-like prefix for morphological matching (e.g., leak/leaking/leakage)
    if (tok.length >= 5) {
      addFeature(`p:${tok.slice(0, 5)}`, 1.2);
    }
    // Character 3-grams for fuzzy spelling & domain terms (wi-fi, geyser, etc.)
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 3; j += 1) {
        addFeature(`g:${tok.slice(j, j + 3)}`, 0.35);
      }
    }
    if (i + 1 < tokens.length) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 1.4);
    }
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export async function embedTexts(
  texts: string[],
  options: { allowExternalAi?: boolean } = {}
): Promise<{ vectors: number[][]; mode: "provider" | "local" }> {
  if (texts.length === 0) return { vectors: [], mode: "local" };

  const useProviderEmbeddings = process.env.RAG_USE_PROVIDER_EMBEDDINGS === "true";
  if (useProviderEmbeddings) {
    const adapter = createLlmAdapter();
    if (adapter && adapter.isConfigured() && (!adapter.isExternal || options.allowExternalAi)) {
      try {
        const providerVectors = await adapter.embed(texts);
        if (
          providerVectors.length === texts.length &&
          providerVectors.every((v) => Array.isArray(v) && v.length > 0)
        ) {
          return { vectors: providerVectors, mode: "provider" };
        }
      } catch {
        // Automatic fallback to deterministic local semantic vectors
      }
    }
  }

  return {
    vectors: texts.map((t) => computeLocalEmbedding(t)),
    mode: "local",
  };
}
