import type { IComplaint } from "../../models";
import { analyzeSentiment } from "../../utils/nlpEngine";

export interface PrioritySignalBreakdown {
  signal: string;
  points: number;
  detail: string;
}

export interface DynamicPriorityResult {
  complaint_id: string;
  previousScore: number;
  previousPriority: string;
  dynamicScore: number;
  dynamicPriority: "High" | "Medium" | "Low";
  delta: number;
  breakdown: PrioritySignalBreakdown[];
}

const CATEGORY_SEVERITY_POINTS: Record<string, number> = {
  "Safety & Ethics": 25,
  Hostel: 18,
  "IT & Wi-Fi": 16,
  Transport: 15,
  Classroom: 14,
  Canteen: 14,
  Administration: 12,
  Library: 10,
  Other: 8,
};

const SAFETY_KEYWORDS = [
  "fire",
  "spark",
  "short circuit",
  "electric shock",
  "gas leak",
  "harassment",
  "ragging",
  "medical",
  "injury",
  "bleeding",
  "collapse",
  "flood",
  "burst",
  "assault",
  "emergency",
  "sos",
  "unsafe",
  "threat",
];

export function computeDynamicPriority(
  complaint: Partial<IComplaint>,
  context: {
    reporterHistoryCount?: number;
    clusterSize?: number;
    nowMs?: number;
  } = {}
): DynamicPriorityResult {
  const nowMs = context.nowMs ?? Date.now();
  const descLower = String(complaint.description || "").toLowerCase();

  // 1. Sentiment & Frustration (0..22 pts)
  const sentiment = complaint.sentiment?.frustrationLevel
    ? complaint.sentiment
    : analyzeSentiment(String(complaint.description || ""));
  const frustration = Math.max(0, Math.min(100, Number(sentiment.frustrationLevel || 25)));
  const sentimentPts = Math.round((frustration / 100) * 22);

  // 2. Repeat / Duplicate Count (upvotes + cluster size, 0..20 pts)
  const upvotes = Math.max(1, Number(complaint.upvote_count || 1));
  const clusterSize = Math.max(1, Number(context.clusterSize || 1));
  const effectiveRepeats = upvotes + (clusterSize - 1) * 2;
  const repeatPts = Math.min(20, Math.round(Math.log2(effectiveRepeats + 1) * 6));

  // 3. Category Severity (8..25 pts)
  const category = String(complaint.category || "Other");
  const categoryPts = CATEGORY_SEVERITY_POINTS[category] ?? 10;

  // 4. Reporter History (prior unresolved complaints + reopen count, 0..15 pts)
  const priorReports = Math.max(0, Number(context.reporterHistoryCount || 0));
  const reopens = Math.max(0, Number(complaint.reopen_count || 0));
  const historyPts = Math.min(15, priorReports * 3 + reopens * 5);

  // 5. Safety Keywords & Emergency Flag (0..28 pts)
  const matchedSafety = SAFETY_KEYWORDS.filter((kw) => descLower.includes(kw));
  const safetyPts = complaint.is_emergency
    ? 28
    : Math.min(28, matchedSafety.length * 10);

  // 6. Ticket Age relative to SLA (0..15 pts)
  const slaHours = Math.max(1, Number(complaint.sla_hours) || 72);
  let ageHours = 0;
  if (complaint.date_submitted) {
    const subMs = Date.parse(complaint.date_submitted);
    if (!Number.isNaN(subMs)) {
      ageHours = Math.max(0, (nowMs - subMs) / 3_600_000);
    }
  }
  const ageRatio = Math.min(1.5, ageHours / slaHours);
  const agePts = Math.min(15, Math.round(ageRatio * 10));

  const dynamicScore = Math.max(
    1,
    Math.min(125, sentimentPts + repeatPts + categoryPts + historyPts + safetyPts + agePts)
  );
  const dynamicPriority: "High" | "Medium" | "Low" =
    dynamicScore >= 60 ? "High" : dynamicScore >= 32 ? "Medium" : "Low";

  const previousScore = Number(complaint.priority_score || 27);
  const previousPriority = String(complaint.priority || "Medium");

  const breakdown: PrioritySignalBreakdown[] = [
    {
      signal: "Sentiment & Frustration",
      points: sentimentPts,
      detail: `${sentiment.label || "Neutral"} (${frustration}% frustration)`,
    },
    {
      signal: "Repeat / Cluster Volume",
      points: repeatPts,
      detail: `${upvotes} upvote(s), cluster size ${clusterSize}`,
    },
    {
      signal: "Category Severity",
      points: categoryPts,
      detail: `${category} base weight`,
    },
    {
      signal: "Reporter & Reopen History",
      points: historyPts,
      detail: `${priorReports} prior ticket(s), ${reopens} reopen(s)`,
    },
    {
      signal: "Safety Keywords & SOS",
      points: safetyPts,
      detail: complaint.is_emergency
        ? "Emergency SOS flag active"
        : matchedSafety.length > 0
          ? `Matched: ${matchedSafety.slice(0, 4).join(", ")}`
          : "No critical safety triggers",
    },
    {
      signal: "Ticket Age vs SLA",
      points: agePts,
      detail: `${Math.round(ageHours)}h open against ${slaHours}h SLA`,
    },
  ];

  return {
    complaint_id: String(complaint.complaint_id || ""),
    previousScore,
    previousPriority,
    dynamicScore,
    dynamicPriority,
    delta: dynamicScore - previousScore,
    breakdown,
  };
}
