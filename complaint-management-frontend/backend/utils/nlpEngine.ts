export type PriorityLevel = "High" | "Medium" | "Low";

export interface CategoryKeywordSpec {
  department: string;
  assignee: string;
  zone: string;
  terms: Array<[string, number]>;
}

export interface PriorityTierResult {
  urgency: number;
  severity: number;
  impact: number;
  priority_score: number;
  priority: PriorityLevel;
}

export interface ComplaintClassification extends PriorityTierResult {
  suggestedCategory: string;
  suggestedDepartment: string;
  suggestedAssignee: string;
  suggestedZone: string;
  confidence: number;
  keywords: string[];
}

export interface ComplaintRecordLike {
  complaint_id?: string;
  category?: string;
  department?: string;
  status?: string;
  priority?: string;
  location?: string;
  campus_zone?: string;
  description?: string;
  date_submitted?: string;
  is_overdue?: boolean;
  is_archived?: boolean;
  upvote_count?: number;
  sla_hours?: number;
  sentiment?: unknown;
}

export interface SimilarComplaintMatch {
  complaint_id: string | undefined;
  category: string | undefined;
  status: string | undefined;
  location: string | undefined;
  description: string | undefined;
  upvote_count: number;
  similarity: number;
}

export interface CategoryPrediction {
  category: string;
  riskScore: number;
  riskLevel: "Stable" | "Rising Trend" | "Critical Risk";
  forecastWindow: string;
  openTickets: number;
  recentVolume: number;
  escalatedCount: number;
  hotspotZone: string;
  recurringSignals: string[];
  recommendation: string;
}

export interface ZoneHotspot {
  zone: string;
  total: number;
  open: number;
  high: number;
}

export interface CampusPredictionReport {
  generatedAt: string;
  overallRiskLevel: "Low" | "Moderate" | "High";
  predictions: CategoryPrediction[];
  zoneHotspots: ZoneHotspot[];
  recurringIssues?: unknown[];
  departmentForecast?: unknown[];
}

interface AiAdvancedEngineModule {
  analyzeSentiment: (text: string) => Record<string, unknown>;
  inspectMediaEvidence: (params: {
    filename?: string;
    mimeType?: string;
    visualHints?: string;
    description?: string;
  }) => { findings: Array<{ defectType: string } & Record<string, unknown>> } & Record<string, unknown>;
  summarizeComplaintThread: (ticket: ComplaintRecordLike) => string;
  detectRecurringIssues: (complaints?: ComplaintRecordLike[]) => unknown[];
  forecastDepartmentWorkload: (complaints?: ComplaintRecordLike[]) => unknown[];
  translateTextPhrase: (text: string, targetLang?: string) => Record<string, unknown>;
  generateChatbotReply: (params: {
    message: string;
    complaints?: ComplaintRecordLike[];
    kbArticles?: unknown[];
    classifyFn?: typeof classifyComplaint;
  }) => Record<string, unknown>;
}

// CommonJS interop for aiAdvancedEngine.js (scheduled for Phase 2 TS migration)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const aiAdvanced = require("./aiAdvancedEngine") as AiAdvancedEngineModule;

export const CATEGORY_KEYWORDS: Record<string, CategoryKeywordSpec> = {
  Hostel: {
    department: "Hostel & Residential",
    assignee: "Hostel Manager",
    zone: "Hostel Block B",
    terms: [
      ["hostel", 3],
      ["room", 2],
      ["geyser", 3],
      ["hot water", 3],
      ["water", 2],
      ["bathroom", 2],
      ["washroom", 2],
      ["toilet", 2],
      ["mattress", 2],
      ["warden", 2],
      ["dorm", 2],
      ["bed", 1.5],
      ["fan", 1.5],
      ["exhaust", 2],
      ["leak", 2],
      ["plumbing", 2.5],
      ["mess", 1.5],
    ],
  },
  Transport: {
    department: "Campus Transport",
    assignee: "Transport Manager",
    zone: "Transport Hub",
    terms: [
      ["bus", 3],
      ["shuttle", 3],
      ["transport", 3],
      ["route", 2.5],
      ["driver", 2.5],
      ["late", 1.5],
      ["pass", 1.5],
      ["parking", 2],
      ["gate", 1.5],
      ["vehicle", 2],
      ["commute", 2],
      ["stop", 1.5],
    ],
  },
  Library: {
    department: "Central Library",
    assignee: "Librarian",
    zone: "Central Library",
    terms: [
      ["library", 3],
      ["book", 2.5],
      ["journal", 2.5],
      ["reading", 2],
      ["librarian", 3],
      ["borrow", 2],
      ["fine", 2],
      ["study desk", 2.5],
      ["quiet", 1.5],
      ["archive", 1.5],
      ["catalog", 2],
      ["seat", 1.5],
    ],
  },
  Canteen: {
    department: "Food & Catering",
    assignee: "Canteen Manager",
    zone: "Main Food Court",
    terms: [
      ["canteen", 3],
      ["food", 3],
      ["cafeteria", 3],
      ["hygiene", 2.5],
      ["dispenser", 2],
      ["ro water", 2.5],
      ["drinking water", 2.5],
      ["meal", 2],
      ["kitchen", 2],
      ["snack", 1.5],
      ["billing", 1.5],
      ["utensil", 2],
    ],
  },
  Classroom: {
    department: "Academic Facilities",
    assignee: "Technical Staff",
    zone: "Academic Block A",
    terms: [
      ["classroom", 3],
      ["projector", 3],
      ["hdmi", 2.5],
      ["lectern", 2.5],
      ["bench", 2],
      ["chair", 1.5],
      ["board", 2],
      ["lab", 2.5],
      ["ac", 2],
      ["air conditioner", 2.5],
      ["microphone", 2],
      ["speaker", 2],
      ["lighting", 2],
      ["lecture hall", 3],
    ],
  },
  "IT & Wi-Fi": {
    department: "IT & Network Services",
    assignee: "IT Support Desk",
    zone: "IT & Network Center",
    terms: [
      ["wifi", 3],
      ["wi-fi", 3],
      ["internet", 3],
      ["network", 3],
      ["router", 2.5],
      ["access point", 2.5],
      ["portal", 2],
      ["login", 2],
      ["server", 2.5],
      ["dhcp", 2.5],
      ["bandwidth", 2.5],
      ["slow", 1.5],
      ["disconnect", 2],
      ["erp", 2],
      ["email", 1.5],
      ["computer", 2],
      ["software", 2],
    ],
  },
  Administration: {
    department: "Administration & Exam Cell",
    assignee: "Admin Officer",
    zone: "Admin Block",
    terms: [
      ["fee", 2.5],
      ["scholarship", 3],
      ["certificate", 3],
      ["transcript", 3],
      ["id card", 2.5],
      ["office", 2],
      ["administration", 3],
      ["exam", 2.5],
      ["attendance", 2.5],
      ["admission", 2.5],
      ["bonafide", 3],
      ["marks", 2],
      ["approval", 2],
    ],
  },
  "Safety & Ethics": {
    department: "Campus Safety & Grievance Cell",
    assignee: "Chief Safety Officer",
    zone: "Main Gate & Security",
    terms: [
      ["harassment", 3.5],
      ["ragging", 3.5],
      ["safety", 3],
      ["security", 3],
      ["sparking", 3],
      ["fire", 3.5],
      ["short circuit", 3.5],
      ["shock", 3],
      ["theft", 3],
      ["bullying", 3.5],
      ["cctv", 2.5],
      ["emergency", 3],
      ["hazard", 3],
    ],
  },
};

const HIGH_URGENCY_TERMS: readonly string[] = [
  "sparking",
  "fire",
  "shock",
  "short circuit",
  "harassment",
  "ragging",
  "flood",
  "burst",
  "emergency",
  "unsafe",
  "broken",
  "outage",
  "down",
  "danger",
  "urgent",
  "critical",
  "immediately",
  "no water",
  "no power",
];

const MEDIUM_URGENCY_TERMS: readonly string[] = [
  "late",
  "slow",
  "leaking",
  "noise",
  "flicker",
  "loose",
  "dirty",
  "delay",
  "drop",
  "rattling",
  "malfunction",
];

const STOP_WORDS = new Set<string>([
  "the",
  "is",
  "at",
  "which",
  "on",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "for",
  "with",
  "by",
  "from",
  "this",
  "that",
  "has",
  "have",
  "not",
  "been",
  "are",
  "was",
  "were",
  "it",
  "my",
  "our",
  "very",
  "since",
  "there",
  "please",
  "issue",
  "problem",
  "complaint",
]);

function tokenize(text?: string): string[] {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

function buildBigrams(tokens: string[]): string[] {
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

export function computePriorityTier(
  urgency: number | string = 3,
  severity: number | string = 3,
  impact: number | string = 3
): PriorityTierResult {
  const u = Math.min(5, Math.max(1, Number(urgency) || 3));
  const s = Math.min(5, Math.max(1, Number(severity) || 3));
  const im = Math.min(5, Math.max(1, Number(impact) || 3));
  const score = u * s * im;
  let priority: PriorityLevel = "Medium";
  if (score >= 45 || (u >= 4 && s >= 4)) {
    priority = "High";
  } else if (score <= 18 && u <= 2 && s <= 3) {
    priority = "Low";
  }
  return { urgency: u, severity: s, impact: im, priority_score: score, priority };
}

export function classifyComplaint(
  description?: string,
  location = ""
): ComplaintClassification {
  const fullText = `${description || ""} ${location || ""}`.toLowerCase();
  const scores: Record<string, number> = {};
  const matchedKeywords: Record<string, string[]> = {};

  for (const [category, spec] of Object.entries(CATEGORY_KEYWORDS)) {
    let score = 0;
    const hits: string[] = [];
    for (const [term, weight] of spec.terms) {
      if (fullText.includes(term)) {
        score += weight;
        hits.push(term);
      }
    }
    scores[category] = score;
    matchedKeywords[category] = hits;
  }

  let bestCategory = "Other";
  let bestScore = 0;
  let totalScore = 0;

  for (const [cat, sc] of Object.entries(scores)) {
    totalScore += sc;
    if (sc > bestScore) {
      bestScore = sc;
      bestCategory = cat;
    }
  }

  const confidence =
    bestScore === 0
      ? 38
      : Math.min(97, Math.round(55 + (bestScore / Math.max(totalScore, bestScore)) * 40));

  let highHits = 0;
  for (const term of HIGH_URGENCY_TERMS) {
    if (fullText.includes(term)) highHits += 1;
  }
  let medHits = 0;
  for (const term of MEDIUM_URGENCY_TERMS) {
    if (fullText.includes(term)) medHits += 1;
  }

  let urgency = 2;
  let severity = 2;
  let impact = 2;

  if (highHits >= 2 || bestCategory === "Safety & Ethics") {
    urgency = 5;
    severity = 5;
    impact = 4;
  } else if (highHits === 1) {
    urgency = 4;
    severity = 4;
    impact = 3;
  } else if (medHits >= 1) {
    urgency = 3;
    severity = 3;
    impact = 3;
  }

  if (
    fullText.includes("all students") ||
    fullText.includes("entire") ||
    fullText.includes("floor") ||
    fullText.includes("hostel")
  ) {
    impact = Math.min(5, impact + 1);
  }

  const priorityMatrix = computePriorityTier(urgency, severity, impact);
  const spec = CATEGORY_KEYWORDS[bestCategory];

  return {
    suggestedCategory: bestCategory,
    suggestedDepartment: spec ? spec.department : "General Administration",
    suggestedAssignee: spec ? spec.assignee : "College Administration",
    suggestedZone: spec ? spec.zone : "Admin Block",
    confidence,
    keywords: matchedKeywords[bestCategory] || [],
    ...priorityMatrix,
  };
}

export function findSimilarComplaints(
  description?: string,
  existingComplaints: ComplaintRecordLike[] = [],
  limit = 4
): SimilarComplaintMatch[] {
  const tokensA = tokenize(description);
  if (tokensA.length < 2) return [];

  const setA = new Set<string>([...tokensA, ...buildBigrams(tokensA)]);
  const matches: SimilarComplaintMatch[] = [];

  for (const item of existingComplaints) {
    if (item.is_archived) continue;
    const tokensB = tokenize(
      `${item.description || ""} ${item.location || ""} ${item.category || ""}`
    );
    if (tokensB.length === 0) continue;

    const setB = new Set<string>([...tokensB, ...buildBigrams(tokensB)]);
    let intersection = 0;
    for (const tok of setA) {
      if (setB.has(tok)) intersection += 1;
    }

    const union = setA.size + setB.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    const cosine = intersection / Math.sqrt(setA.size * setB.size);
    const similarity = Math.round((jaccard * 0.45 + cosine * 0.55) * 100);

    if (similarity >= 24) {
      matches.push({
        complaint_id: item.complaint_id,
        category: item.category,
        status: item.status,
        location: item.location,
        description: item.description,
        upvote_count: item.upvote_count || 1,
        similarity,
      });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
}

interface CategoryAggregate {
  category: string;
  total: number;
  open: number;
  highPriority: number;
  escalated: number;
  overdue: number;
  recent7d: number;
  tokens: Map<string, number>;
  zones: Map<string, number>;
}

const CATEGORY_RECOMMENDATIONS: Record<string, string> = {
  Hostel:
    "Schedule preventive plumbing & electrical inspection across hostel blocks before weekend peak.",
  "IT & Wi-Fi":
    "Audit access point DHCP leases and switch uplinks in high-density reading zones.",
  Transport:
    "Review morning shuttle dispatch buffer and add backup fleet coverage on delayed routes.",
  Classroom:
    "Run pre-class AV/HDMI diagnostics and spare cable stocking across lecture halls.",
  Canteen:
    "Increase water filter sanitization checks and inspect peak-hour serving counters.",
  Library: "Inspect desk power strips and expand quiet-zone seating capacity.",
  Administration:
    "Deploy batch processing window for student certificates and fee desk tickets.",
  "Safety & Ethics":
    "Immediate safety audit, lighting/CCTV verification, and committee review required.",
};

function predictCampusIssuesBase(
  complaints: ComplaintRecordLike[] = []
): CampusPredictionReport {
  const active = complaints.filter((c) => !c.is_archived);
  if (active.length === 0) {
    return {
      generatedAt: new Date().toISOString(),
      overallRiskLevel: "Low",
      predictions: [],
      zoneHotspots: [],
    };
  }

  const byCategory = new Map<string, CategoryAggregate>();
  const byZone = new Map<string, ZoneHotspot>();
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const c of active) {
    const cat = c.category || "Other";
    const catEntry: CategoryAggregate = byCategory.get(cat) || {
      category: cat,
      total: 0,
      open: 0,
      highPriority: 0,
      escalated: 0,
      overdue: 0,
      recent7d: 0,
      tokens: new Map<string, number>(),
      zones: new Map<string, number>(),
    };

    catEntry.total += 1;
    if (c.status !== "Resolved") catEntry.open += 1;
    if (c.priority === "High") catEntry.highPriority += 1;
    if (c.status === "Escalated") catEntry.escalated += 1;
    if (c.is_overdue) catEntry.overdue += 1;

    const submittedMs = Date.parse(c.date_submitted || "");
    if (!Number.isNaN(submittedMs) && now - submittedMs <= sevenDaysMs) {
      catEntry.recent7d += 1;
    }

    for (const tok of tokenize(c.description)) {
      catEntry.tokens.set(tok, (catEntry.tokens.get(tok) || 0) + 1);
    }

    const zone = c.campus_zone || c.location || "General Campus";
    catEntry.zones.set(zone, (catEntry.zones.get(zone) || 0) + 1);
    byCategory.set(cat, catEntry);

    const zEntry: ZoneHotspot = byZone.get(zone) || { zone, total: 0, open: 0, high: 0 };
    zEntry.total += 1;
    if (c.status !== "Resolved") zEntry.open += 1;
    if (c.priority === "High") zEntry.high += 1;
    byZone.set(zone, zEntry);
  }

  const predictions: CategoryPrediction[] = [];
  for (const entry of byCategory.values()) {
    const riskScore = Math.min(
      98,
      Math.round(
        entry.open * 12 +
          entry.highPriority * 14 +
          entry.escalated * 16 +
          entry.overdue * 15 +
          entry.recent7d * 8
      )
    );

    const topKeywords = Array.from(entry.tokens.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([word]) => word);

    const topZone =
      Array.from(entry.zones.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "Campus-wide";

    let riskLevel: CategoryPrediction["riskLevel"] = "Stable";
    if (riskScore >= 65) riskLevel = "Critical Risk";
    else if (riskScore >= 38) riskLevel = "Rising Trend";

    predictions.push({
      category: entry.category,
      riskScore,
      riskLevel,
      forecastWindow: "Next 7–14 days",
      openTickets: entry.open,
      recentVolume: entry.recent7d,
      escalatedCount: entry.escalated,
      hotspotZone: topZone,
      recurringSignals: topKeywords,
      recommendation:
        CATEGORY_RECOMMENDATIONS[entry.category] ||
        "Monitor incoming ticket velocity and allocate backup staff.",
    });
  }

  predictions.sort((a, b) => b.riskScore - a.riskScore);
  const maxScore = predictions[0]?.riskScore || 0;
  const overallRiskLevel: CampusPredictionReport["overallRiskLevel"] =
    maxScore >= 65 ? "High" : maxScore >= 38 ? "Moderate" : "Low";

  const zoneHotspots = Array.from(byZone.values()).sort(
    (a, b) => b.open * 2 + b.total - (a.open * 2 + a.total)
  );

  return {
    generatedAt: new Date().toISOString(),
    overallRiskLevel,
    predictions,
    zoneHotspots,
  };
}

export function predictCampusIssues(
  complaints: ComplaintRecordLike[] = []
): CampusPredictionReport {
  const base = predictCampusIssuesBase(complaints);
  return {
    ...base,
    recurringIssues: aiAdvanced.detectRecurringIssues(complaints),
    departmentForecast: aiAdvanced.forecastDepartmentWorkload(complaints),
  };
}

export const analyzeSentiment = aiAdvanced.analyzeSentiment;
export const inspectMediaEvidence = aiAdvanced.inspectMediaEvidence;
export const summarizeComplaintThread = aiAdvanced.summarizeComplaintThread;
export const detectRecurringIssues = aiAdvanced.detectRecurringIssues;
export const forecastDepartmentWorkload = aiAdvanced.forecastDepartmentWorkload;
export const translateTextPhrase = aiAdvanced.translateTextPhrase;
export const generateChatbotReply = aiAdvanced.generateChatbotReply;
