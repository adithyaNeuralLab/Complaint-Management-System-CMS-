import { z } from "zod";
import type {
  AnalyticsChartType,
  AnalyticsDimension,
  AnalyticsMetric,
} from "../../models";
import { ValidationError } from "../../utils/errors";
import type { AnalyticsFilterSpec, AnalyticsQueryPlan } from "./aggregationService";

const UNSAFE_QUERY_PATTERNS = [
  /\$where/i,
  /\$ne\b/i,
  /\$gt\b/i,
  /\$lt\b/i,
  /\$regex/i,
  /\$lookup/i,
  /db\.\w+/i,
  /\beval\s*\(/i,
  /\bfunction\s*\(/i,
  /;\s*(drop|delete|remove|update)\b/i,
];

export const validatedQueryPlanSchema = z.object({
  dimension: z.enum([
    "category",
    "department",
    "campus_zone",
    "status",
    "priority",
    "assigned_to",
    "month",
  ]),
  metric: z.enum([
    "count",
    "avg_resolution_hours",
    "avg_csat",
    "sla_compliance_pct",
    "overdue_count",
    "reopen_count",
  ]),
  chartType: z.enum(["bar", "line", "area", "pie", "table"]),
  filters: z
    .object({
      category: z.string().max(80).optional(),
      department: z.string().max(120).optional(),
      campus_zone: z.string().max(120).optional(),
      status: z.enum(["Pending", "In Progress", "Escalated", "Resolved"]).optional(),
      priority: z.enum(["High", "Medium", "Low"]).optional(),
      isOverdue: z.boolean().optional(),
      dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    })
    .strict(),
  explanation: z.string().max(500),
  interpretedTokens: z.array(z.string()).max(20),
});

const CATEGORY_ALIASES: Array<[RegExp, string]> = [
  [/\bhostel\b/i, "Hostel"],
  [/\b(it|wi-?fi|network|internet)\b/i, "IT & Wi-Fi"],
  [/\bclassroom\b|\bprojector\b|\blecture\b/i, "Classroom"],
  [/\bcanteen\b|\bfood\b|\bmess\b/i, "Canteen"],
  [/\blibrary\b/i, "Library"],
  [/\btransport\b|\bbus\b/i, "Transport"],
  [/\bsafety\b|\bethics\b|\bsecurity\b/i, "Safety & Ethics"],
  [/\badmin(istration)?\b/i, "Administration"],
];

function formatDateIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Safely translates a natural-language analytics prompt (e.g.
 * "Show hostel complaints last month by status") into a strictly allowlisted,
 * Zod-validated AnalyticsQueryPlan AST. Never constructs or executes raw DB queries.
 */
export function parseNaturalLanguageToQueryPlan(
  rawPrompt: string,
  now = new Date()
): AnalyticsQueryPlan {
  const prompt = String(rawPrompt || "").trim();
  if (prompt.length < 3) {
    throw new ValidationError("Please enter an analytics question (at least 3 characters).");
  }

  for (const pat of UNSAFE_QUERY_PATTERNS) {
    if (pat.test(prompt)) {
      throw new ValidationError(
        "Blocked unsafe query operator in natural-language analytics prompt. Use plain English metrics & filters."
      );
    }
  }

  const lower = prompt.toLowerCase();
  const tokens: string[] = [];
  const filters: AnalyticsFilterSpec = {};

  // 1. Detect time range phrases
  if (/\blast month\b/.test(lower)) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    filters.dateFrom = formatDateIso(start);
    filters.dateTo = formatDateIso(end);
    tokens.push(`date:${filters.dateFrom}..${filters.dateTo}`);
  } else if (/\bthis month\b/.test(lower)) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    filters.dateFrom = formatDateIso(start);
    filters.dateTo = formatDateIso(now);
    tokens.push(`date:${filters.dateFrom}..${filters.dateTo}`);
  } else if (/\blast\s+(?:7|seven)\s+days\b|\blast week\b/.test(lower)) {
    const start = new Date(now.getTime() - 7 * 24 * 3_600_000);
    filters.dateFrom = formatDateIso(start);
    filters.dateTo = formatDateIso(now);
    tokens.push("date:last_7d");
  } else if (/\blast\s+(?:30|thirty)\s+days\b/.test(lower)) {
    const start = new Date(now.getTime() - 30 * 24 * 3_600_000);
    filters.dateFrom = formatDateIso(start);
    filters.dateTo = formatDateIso(now);
    tokens.push("date:last_30d");
  } else if (/\blast\s+(?:90|ninety)\s+days\b|\blast quarter\b/.test(lower)) {
    const start = new Date(now.getTime() - 90 * 24 * 3_600_000);
    filters.dateFrom = formatDateIso(start);
    filters.dateTo = formatDateIso(now);
    tokens.push("date:last_90d");
  }

  // 2. Detect explicit category filter (unless comparing "by category")
  for (const [regex, canonical] of CATEGORY_ALIASES) {
    if (regex.test(lower)) {
      filters.category = canonical;
      tokens.push(`category=${canonical}`);
      break;
    }
  }

  // 3. Detect status / priority / overdue filters
  if (/\boverdue\b|\bbreached\b/.test(lower)) {
    filters.isOverdue = true;
    tokens.push("isOverdue=true");
  }
  if (/\bhigh priority\b|\bcritical\b|\burgent\b/.test(lower)) {
    filters.priority = "High";
    tokens.push("priority=High");
  } else if (/\bmedium priority\b/.test(lower)) {
    filters.priority = "Medium";
    tokens.push("priority=Medium");
  } else if (/\blow priority\b/.test(lower)) {
    filters.priority = "Low";
    tokens.push("priority=Low");
  }

  if (/\bresolved\b|\bfixed\b/.test(lower) && !/\bresolution time\b|\bmttr\b/.test(lower)) {
    filters.status = "Resolved";
    tokens.push("status=Resolved");
  } else if (/\bescalated\b/.test(lower)) {
    filters.status = "Escalated";
    tokens.push("status=Escalated");
  } else if (/\bpending\b/.test(lower)) {
    filters.status = "Pending";
    tokens.push("status=Pending");
  } else if (/\bin progress\b/.test(lower)) {
    filters.status = "In Progress";
    tokens.push("status=In Progress");
  }

  // 4. Detect metric
  let metric: AnalyticsMetric = "count";
  if (/\bmttr\b|\bresolution time\b|\baverage time\b|\bhow fast\b/.test(lower)) {
    metric = "avg_resolution_hours";
  } else if (/\bcsat\b|\brating\b|\bsatisfaction\b/.test(lower)) {
    metric = "avg_csat";
  } else if (/\bsla\b|\bcompliance\b/.test(lower)) {
    metric = "sla_compliance_pct";
  } else if (/\breopen/.test(lower)) {
    metric = "reopen_count";
  } else if (/\boverdue\b/.test(lower) && /\bcount\b|\bmost\b|\btop\b/.test(lower)) {
    metric = "overdue_count";
  }
  tokens.push(`metric=${metric}`);

  // 5. Detect group-by dimension
  let dimension: AnalyticsDimension = "category";
  if (/\bby department\b|\bper department\b|\bdepartments?\b/.test(lower)) {
    dimension = "department";
  } else if (/\bby zone\b|\bper zone\b|\bcampus zone\b|\bby location\b/.test(lower)) {
    dimension = "campus_zone";
  } else if (/\bby status\b|\bper status\b/.test(lower)) {
    dimension = "status";
  } else if (/\bby priority\b|\bper priority\b/.test(lower)) {
    dimension = "priority";
  } else if (/\bby officer\b|\bby assignee\b|\bper officer\b/.test(lower)) {
    dimension = "assigned_to";
  } else if (/\bby month\b|\bmonthly\b|\btrend\b|\bover time\b/.test(lower)) {
    dimension = "month";
  } else if (/\bby category\b|\bper category\b/.test(lower)) {
    dimension = "category";
  } else if (filters.category) {
    // If user filtered to a single category without specifying "by ...", break down by status
    dimension = "status";
  }
  tokens.push(`groupBy=${dimension}`);

  // 6. Pick optimal chart type
  let chartType: AnalyticsChartType = "bar";
  if (/\bpie\b|\bshare\b|\bbreakdown\b/.test(lower)) chartType = "pie";
  else if (/\bline\b|\btrend\b|\bover time\b|\bmonthly\b/.test(lower) || dimension === "month") {
    chartType = "line";
  } else if (/\barea\b/.test(lower)) chartType = "area";

  const explanation = `Validated query plan: metric '${metric}' grouped by '${dimension}'${
    Object.keys(filters).length > 0
      ? ` with filters (${Object.entries(filters)
          .map(([k, v]) => `${k}=${String(v)}`)
          .join(", ")})`
      : " across all active complaints"
  }.`;

  // Final strict Zod validation ensures only allowlisted AST values ever reach MongoDB
  const validated = validatedQueryPlanSchema.parse({
    dimension,
    metric,
    chartType,
    filters,
    explanation,
    interpretedTokens: tokens,
  });

  return validated;
}
