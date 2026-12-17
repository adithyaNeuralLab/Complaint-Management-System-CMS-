import crypto from "crypto";
import mongoose from "mongoose";
import { Complaint, KnowledgeArticle, VectorDocument, type IVectorDocument } from "../../models";
import { logger } from "../../utils/logger";
import { maskPii } from "../llm/piiMasker";
import { cosineSimilarity, embedTexts, tokenizeForRag } from "./embeddings";
import { CAMPUS_POLICY_DOCUMENTS } from "./policyDocs";

export interface RagCitation {
  sourceId: string;
  sourceType: "kb" | "resolved_complaint" | "policy";
  title: string;
  snippet: string;
  category: string;
  score: number;
}

export interface RagIndexStats {
  totalDocuments: number;
  byType: Record<"kb" | "resolved_complaint" | "policy", number>;
  vectorMode: "atlas" | "local";
  lastIndexedAt: string | null;
}

interface RawCorpusEntry {
  docId: string;
  sourceType: "kb" | "resolved_complaint" | "policy";
  sourceId: string;
  title: string;
  content: string;
  category: string;
  contentHash: string;
}

// Fast in-memory vector cache (also serves as offline HNSW/cosine fallback when MongoDB is unavailable)
const inMemoryIndex = new Map<string, IVectorDocument>();
let lastIndexedAt: string | null = null;

function sha256Short(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function getVectorSearchMode(): "atlas" | "local" {
  return process.env.VECTOR_SEARCH_MODE === "atlas" ? "atlas" : "local";
}

function buildStaticPolicyEntries(): RawCorpusEntry[] {
  return CAMPUS_POLICY_DOCUMENTS.map((pol) => {
    const content = `${pol.title}. ${pol.content}`;
    return {
      docId: `policy:${pol.policyId}`,
      sourceType: "policy",
      sourceId: pol.policyId,
      title: pol.title,
      content,
      category: pol.category,
      contentHash: sha256Short(content),
    };
  });
}

async function gatherCorpusEntries(): Promise<RawCorpusEntry[]> {
  const entries: RawCorpusEntry[] = [...buildStaticPolicyEntries()];

  if (mongoose.connection.readyState !== 1) {
    return entries;
  }

  const [kbArticles, resolvedComplaints] = await Promise.all([
    KnowledgeArticle.find({}, { title: 1, category: 1, tags: 1, summary: 1, steps: 1 }).lean(),
    Complaint.find(
      {
        status: "Resolved",
        is_confidential: { $ne: true },
        is_archived: { $ne: true },
      },
      {
        complaint_id: 1,
        category: 1,
        campus_zone: 1,
        location: 1,
        description: 1,
        feedback: 1,
        assigned_to: 1,
      }
    )
      .limit(200)
      .lean(),
  ]);

  kbArticles.forEach((kb, idx) => {
    const rawId = kb._id ? String(kb._id).slice(-6).toUpperCase() : String(idx + 1);
    const sourceId = `KB-${rawId}`;
    const stepsText = Array.isArray(kb.steps) ? kb.steps.join(" ") : "";
    const tagsText = Array.isArray(kb.tags) ? kb.tags.join(", ") : "";
    const content = `${kb.title}. ${kb.summary || ""} Steps: ${stepsText} Tags: ${tagsText}`.trim();
    entries.push({
      docId: `kb:${sourceId}`,
      sourceType: "kb",
      sourceId,
      title: String(kb.title || "Knowledge Base Article"),
      content,
      category: String(kb.category || "General"),
      contentHash: sha256Short(content),
    });
  });

  for (const c of resolvedComplaints) {
    const sourceId = String(c.complaint_id || "TICKET");
    // Strip any PII from historical resolved complaints before indexing into RAG
    const safeDesc = maskPii(String(c.description || "")).maskedText;
    const safeFeedback = maskPii(String(c.feedback || "")).maskedText;
    const content = `Resolved ticket ${sourceId} (${c.category}, ${c.campus_zone || c.location || "Campus"}): ${safeDesc}. Resolution: ${safeFeedback || "Resolved by campus staff."}`;
    entries.push({
      docId: `resolved_complaint:${sourceId}`,
      sourceType: "resolved_complaint",
      sourceId,
      title: `Resolved ${sourceId} · ${c.category}`,
      content,
      category: String(c.category || "General"),
      contentHash: sha256Short(content),
    });
  }

  return entries;
}

export async function reindexRagCorpus(options: { allowExternalAi?: boolean } = {}): Promise<RagIndexStats> {
  const entries = await gatherCorpusEntries();
  const { vectors } = await embedTexts(
    entries.map((e) => `${e.title}\n${e.category}\n${e.content}`),
    { allowExternalAi: options.allowExternalAi }
  );

  inMemoryIndex.clear();
  const bulkOps: Array<{
    updateOne: {
      filter: { docId: string };
      update: { $set: IVectorDocument };
      upsert: boolean;
    };
  }> = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const doc: IVectorDocument = {
      ...entry,
      embedding: vectors[i] || [],
    };
    inMemoryIndex.set(doc.docId, doc);
    bulkOps.push({
      updateOne: {
        filter: { docId: doc.docId },
        update: { $set: doc },
        upsert: true,
      },
    });
  }

  if (mongoose.connection.readyState === 1 && bulkOps.length > 0) {
    try {
      const activeIds = entries.map((e) => e.docId);
      await VectorDocument.bulkWrite(bulkOps, { ordered: false });
      await VectorDocument.deleteMany({ docId: { $nin: activeIds } });
    } catch (err) {
      logger.warn({ err }, "VectorDocument MongoDB persistence failed; keeping in-memory RAG index");
    }
  }

  lastIndexedAt = new Date().toISOString();
  return getRagStats();
}

function lexicalOverlapScore(queryTokens: string[], docText: string): number {
  if (queryTokens.length === 0) return 0;
  const hay = docText.toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    if (hay.includes(tok)) hits += 1;
  }
  return hits / queryTokens.length;
}

async function queryAtlasVectorSearch(
  queryVector: number[],
  topK: number,
  category?: string
): Promise<RagCitation[] | null> {
  if (getVectorSearchMode() !== "atlas" || mongoose.connection.readyState !== 1) {
    return null;
  }
  try {
    const indexName = process.env.VECTOR_INDEX_NAME || "cms_vector_index";
    const vectorStage: {
      index: string;
      path: string;
      queryVector: number[];
      numCandidates: number;
      limit: number;
      filter?: Record<string, unknown>;
    } = {
      index: indexName,
      path: "embedding",
      queryVector,
      numCandidates: Math.max(20, topK * 6),
      limit: topK,
    };
    if (category) {
      vectorStage.filter = { category };
    }
    const rows = (await VectorDocument.aggregate([
      { $vectorSearch: vectorStage },
      {
        $project: {
          sourceId: 1,
          sourceType: 1,
          title: 1,
          content: 1,
          category: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ])) as Array<{
      sourceId: string;
      sourceType: "kb" | "resolved_complaint" | "policy";
      title: string;
      content: string;
      category: string;
      score: number;
    }>;

    return rows.map((r) => ({
      sourceId: r.sourceId,
      sourceType: r.sourceType,
      title: r.title,
      snippet: String(r.content || "").slice(0, 260),
      category: r.category,
      score: Number((r.score || 0).toFixed(3)),
    }));
  } catch (err) {
    logger.warn({ err }, "Atlas $vectorSearch unavailable on current MongoDB; using local cosine index");
    return null;
  }
}

export async function searchRagContext(
  query: string,
  options: {
    topK?: number;
    minScore?: number;
    category?: string;
    allowExternalAi?: boolean;
  } = {}
): Promise<RagCitation[]> {
  const topK = Math.max(1, Math.min(8, options.topK ?? 4));
  const minScore = options.minScore ?? 0.14;

  // Ensure index is populated
  if (inMemoryIndex.size === 0) {
    if (mongoose.connection.readyState === 1) {
      const existing = await VectorDocument.find({}).lean();
      if (existing.length > 0) {
        for (const doc of existing) {
          inMemoryIndex.set(doc.docId, doc);
        }
      } else {
        await reindexRagCorpus({ allowExternalAi: options.allowExternalAi });
      }
    } else {
      await reindexRagCorpus({ allowExternalAi: options.allowExternalAi });
    }
  }

  const { vectors } = await embedTexts([query], { allowExternalAi: options.allowExternalAi });
  const queryVector = vectors[0] || [];

  // Try MongoDB Atlas Vector Search first when enabled
  const atlasHits = await queryAtlasVectorSearch(queryVector, topK, options.category);
  if (atlasHits && atlasHits.length > 0) {
    return atlasHits.filter((h) => h.score >= minScore);
  }

  // Hybrid local vector cosine + lexical overlap ranking
  const queryTokens = tokenizeForRag(query);
  const scored: RagCitation[] = [];

  for (const doc of inMemoryIndex.values()) {
    const vecSim = cosineSimilarity(queryVector, doc.embedding || []);
    const lexSim = lexicalOverlapScore(queryTokens, `${doc.title} ${doc.category} ${doc.content}`);
    const categoryBonus =
      options.category && doc.category.toLowerCase() === options.category.toLowerCase() ? 0.12 : 0;
    const hybridScore = vecSim * 0.55 + lexSim * 0.45 + categoryBonus;
    if (hybridScore >= minScore) {
      scored.push({
        sourceId: doc.sourceId,
        sourceType: doc.sourceType,
        title: doc.title,
        snippet: doc.content.slice(0, 260),
        category: doc.category,
        score: Number(Math.min(1, hybridScore).toFixed(3)),
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function clearInMemoryRagIndex(): void {
  inMemoryIndex.clear();
  lastIndexedAt = null;
}

export function getRagStats(): RagIndexStats {
  const byType: Record<"kb" | "resolved_complaint" | "policy", number> = {
    kb: 0,
    resolved_complaint: 0,
    policy: 0,
  };
  for (const doc of inMemoryIndex.values()) {
    byType[doc.sourceType] = (byType[doc.sourceType] || 0) + 1;
  }
  return {
    totalDocuments: inMemoryIndex.size,
    byType,
    vectorMode: getVectorSearchMode(),
    lastIndexedAt,
  };
}
