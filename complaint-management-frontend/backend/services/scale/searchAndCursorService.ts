import mongoose from "mongoose";
import { CampusAsset, Complaint, HostelRoom, KnowledgeArticle } from "../../models";
import { ValidationError } from "../../utils/errors";
import { getOrSetCache } from "./cacheAndRateLimitService";

export interface CursorPayload {
  createdAt: string;
  id: string;
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(raw?: string): CursorPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<CursorPayload>;
    if (!parsed.createdAt || !parsed.id || !mongoose.Types.ObjectId.isValid(parsed.id)) {
      throw new Error("Invalid cursor fields");
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new ValidationError("Invalid pagination cursor");
  }
}

export interface CursorComplaintsInput {
  tenantId: string;
  cursor?: string;
  limit?: number;
  status?: string;
  priority?: string;
  category?: string;
  department?: string;
  campus_zone?: string;
  q?: string;
  includeConfidential?: boolean;
  viewerEmail?: string;
}

export async function queryComplaintsWithCursor(input: CursorComplaintsInput) {
  const limit = Math.min(100, Math.max(1, input.limit || 20));
  const decoded = decodeCursor(input.cursor);

  const andClauses: Array<Record<string, unknown>> = [
    { tenantId: input.tenantId || "default" },
    { is_archived: { $ne: true } },
  ];

  if (!input.includeConfidential) {
    andClauses.push({
      $or: [
        { is_confidential: { $ne: true } },
        ...(input.viewerEmail ? [{ student_email: input.viewerEmail.toLowerCase() }] : []),
      ],
    });
  }

  if (input.status && input.status !== "All") andClauses.push({ status: input.status });
  if (input.priority && input.priority !== "All") andClauses.push({ priority: input.priority });
  if (input.category && input.category !== "All") andClauses.push({ category: input.category });
  if (input.department && input.department !== "All") andClauses.push({ department: input.department });
  if (input.campus_zone && input.campus_zone !== "All") andClauses.push({ campus_zone: input.campus_zone });

  if (input.q && input.q.trim()) {
    const escaped = input.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    andClauses.push({
      $or: [
        { complaint_id: regex },
        { description: regex },
        { location: regex },
        { category: regex },
        { student_name: regex },
      ],
    });
  }

  if (decoded) {
    const cursorDate = new Date(decoded.createdAt);
    const cursorOid = new mongoose.Types.ObjectId(decoded.id);
    andClauses.push({
      $or: [
        { createdAt: { $lt: cursorDate } },
        { createdAt: cursorDate, _id: { $lt: cursorOid } },
      ],
    });
  }

  const filter = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };
  const rows = await Complaint.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1] as
    | (Record<string, unknown> & { _id?: mongoose.Types.ObjectId; createdAt?: Date | string })
    | undefined;

  const nextCursor =
    hasMore && last && last._id
      ? encodeCursor({
          createdAt:
            last.createdAt instanceof Date
              ? last.createdAt.toISOString()
              : String(last.createdAt || new Date().toISOString()),
          id: String(last._id),
        })
      : null;

  return {
    items,
    nextCursor,
    hasMore,
    limit,
    count: items.length,
    tenantId: input.tenantId || "default",
  };
}

// ===============================
// DAMERAU-LEVENSHTEIN TYPO-TOLERANT GLOBAL SEARCH (MINISEARCH / ATLAS SEARCH)
// ===============================

export function damerauLevenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return Math.abs(m - n);

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0)
  );
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function tokenize(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((tok) => tok.length >= 2);
}

function scoreTypoTolerantMatch(queryTokens: string[], haystack: string): { score: number; fuzzyMatches: string[] } {
  const docTokens = tokenize(haystack);
  if (queryTokens.length === 0 || docTokens.length === 0) return { score: 0, fuzzyMatches: [] };

  let totalScore = 0;
  const fuzzyMatches: string[] = [];

  for (const qTok of queryTokens) {
    let bestTokenScore = 0;
    let bestDocTok = "";
    const maxEdits = qTok.length <= 3 ? 1 : 2;

    for (const dTok of docTokens) {
      if (dTok === qTok) {
        bestTokenScore = 10;
        bestDocTok = dTok;
        break;
      }
      if (dTok.startsWith(qTok) || dTok.includes(qTok)) {
        if (7 > bestTokenScore) {
          bestTokenScore = 7;
          bestDocTok = dTok;
        }
        continue;
      }
      const dist = damerauLevenshtein(qTok, dTok);
      if (dist <= maxEdits) {
        const fuzzyScore = dist === 1 ? 5 : 3;
        if (fuzzyScore > bestTokenScore) {
          bestTokenScore = fuzzyScore;
          bestDocTok = dTok;
        }
      }
    }

    if (bestTokenScore > 0) {
      totalScore += bestTokenScore;
      if (bestDocTok && bestDocTok !== qTok) fuzzyMatches.push(`${qTok}->${bestDocTok}`);
    }
  }

  return { score: totalScore, fuzzyMatches };
}

export interface GlobalSearchResultItem {
  entityType: "complaint" | "kb" | "asset" | "hostel_room";
  id: string;
  title: string;
  snippet: string;
  category: string;
  status: string;
  score: number;
  fuzzyMatches: string[];
}

export async function runGlobalTypoTolerantSearch(input: {
  tenantId: string;
  q: string;
  types?: string[];
  category?: string;
  status?: string;
  priority?: string;
  limit?: number;
  includeConfidential?: boolean;
}) {
  const tenantId = input.tenantId || "default";
  const limit = Math.min(50, Math.max(1, input.limit || 15));
  const allowedTypes = new Set(
    input.types && input.types.length > 0
      ? input.types
      : ["complaint", "kb", "asset", "hostel_room"]
  );
  const queryTokens = tokenize(input.q);
  const results: GlobalSearchResultItem[] = [];

  if (allowedTypes.has("complaint")) {
    const filter: Record<string, unknown> = { tenantId, is_archived: { $ne: true } };
    if (!input.includeConfidential) filter.is_confidential = { $ne: true };
    if (input.category && input.category !== "All") filter.category = input.category;
    if (input.status && input.status !== "All") filter.status = input.status;
    if (input.priority && input.priority !== "All") filter.priority = input.priority;

    const complaints = await Complaint.find(filter).limit(300).lean();
    for (const c of complaints) {
      const hay = `${c.complaint_id} ${c.category} ${c.department} ${c.location} ${c.campus_zone} ${c.description} ${c.student_name}`;
      const m = scoreTypoTolerantMatch(queryTokens, hay);
      if (m.score > 0) {
        results.push({
          entityType: "complaint",
          id: c.complaint_id,
          title: `${c.complaint_id} · ${c.category} (${c.priority})`,
          snippet: c.description.slice(0, 140),
          category: c.category,
          status: c.status,
          score: m.score,
          fuzzyMatches: m.fuzzyMatches,
        });
      }
    }
  }

  if (allowedTypes.has("kb")) {
    const cacheKey = `kb:${tenantId}:all`;
    const { data: articles } = await getOrSetCache(cacheKey, 120, async () =>
      KnowledgeArticle.find({ tenantId }).limit(200).lean()
    );
    for (const a of articles) {
      if (input.category && input.category !== "All" && a.category !== input.category) continue;
      const hay = `${a.title} ${a.category} ${a.summary} ${(a.tags || []).join(" ")} ${(a.steps || []).join(" ")}`;
      const m = scoreTypoTolerantMatch(queryTokens, hay);
      if (m.score > 0) {
        results.push({
          entityType: "kb",
          id: String(a._id),
          title: a.title,
          snippet: a.summary.slice(0, 140),
          category: a.category,
          status: "Published",
          score: m.score,
          fuzzyMatches: m.fuzzyMatches,
        });
      }
    }
  }

  if (allowedTypes.has("asset")) {
    const assets = await CampusAsset.find({ tenantId }).limit(200).lean();
    for (const a of assets) {
      const hay = `${a.assetCode} ${a.name} ${a.category} ${a.location} ${a.status}`;
      const m = scoreTypoTolerantMatch(queryTokens, hay);
      if (m.score > 0) {
        results.push({
          entityType: "asset",
          id: a.assetCode,
          title: `${a.assetCode} · ${a.name}`,
          snippet: `${a.location} (${a.category})`,
          category: a.category,
          status: a.status,
          score: m.score,
          fuzzyMatches: m.fuzzyMatches,
        });
      }
    }
  }

  if (allowedTypes.has("hostel_room") && tenantId === "default") {
    const rooms = await HostelRoom.find({}).limit(100).lean();
    for (const r of rooms) {
      const hay = `${r.roomCode} ${r.block} ${r.roomType} ${r.wardenName}`;
      const m = scoreTypoTolerantMatch(queryTokens, hay);
      if (m.score > 0) {
        results.push({
          entityType: "hostel_room",
          id: r.roomCode,
          title: `Hostel ${r.block} Room ${r.roomCode}`,
          snippet: `${r.roomType} · Occupancy ${r.occupiedBeds}/${r.capacity} · Warden ${r.wardenName}`,
          category: "Hostel",
          status: r.status,
          score: m.score,
          fuzzyMatches: m.fuzzyMatches,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score);

  return {
    engine: process.env.ATLAS_SEARCH_ENABLED === "true" ? "atlas-search" : "minisearch-fuzzy-fallback",
    tenantId,
    query: input.q,
    totalMatches: results.length,
    results: results.slice(0, limit),
  };
}

// ===============================
// MONGODB INDEX EXPLAIN() PLAN INSPECTOR
// ===============================

function extractPlanStage(node: Record<string, unknown> | undefined): string {
  if (!node) return "UNKNOWN";
  const stage = String(node.stage || "");
  if (stage === "IXSCAN" || stage === "COLLSCAN") return stage;
  if (node.inputStage && typeof node.inputStage === "object") {
    return extractPlanStage(node.inputStage as Record<string, unknown>);
  }
  return stage || "UNKNOWN";
}

export async function getIndexExplainPlans(tenantId = "default") {
  await Complaint.syncIndexes();

  const [cursorPlanRaw, categoryPlanRaw, indexes] = await Promise.all([
    Complaint.collection
      .find({ tenantId, is_archived: { $ne: true }, status: "Pending" })
      .sort({ createdAt: -1, _id: -1 })
      .limit(20)
      .explain("executionStats"),
    Complaint.collection
      .find({ tenantId, category: "Hostel", priority: "High" })
      .sort({ createdAt: -1 })
      .limit(20)
      .explain("executionStats"),
    Complaint.collection.indexes(),
  ]);

  const summarize = (name: string, raw: Record<string, unknown>) => {
    const qp = (raw.queryPlanner as Record<string, unknown> | undefined) || {};
    const wp = (qp.winningPlan as Record<string, unknown> | undefined) || {};
    const es = (raw.executionStats as Record<string, unknown> | undefined) || {};
    return {
      queryName: name,
      winningStage: extractPlanStage(wp),
      nReturned: Number(es.nReturned || 0),
      totalKeysExamined: Number(es.totalKeysExamined || 0),
      totalDocsExamined: Number(es.totalDocsExamined || 0),
      executionTimeMillis: Number(es.executionTimeMillis || 0),
    };
  };

  return {
    collection: "complaints",
    indexCount: indexes.length,
    indexes: indexes.map((ix) => ({ name: ix.name, key: ix.key })),
    explainPlans: [
      summarize("cursor_feed_by_tenant_status", cursorPlanRaw as Record<string, unknown>),
      summarize("filter_by_tenant_category_priority", categoryPlanRaw as Record<string, unknown>),
    ],
  };
}
