import {
  Complaint,
  type AnalyticsChartType,
  type AnalyticsDimension,
  type AnalyticsMetric,
  type IComplaint,
} from "../../models";
import {
  canViewerAccessConfidential,
  redactComplaintForViewer,
  type ViewerIdentity,
} from "../complaintHelpers";

export interface AnalyticsFilterSpec {
  category?: string;
  department?: string;
  campus_zone?: string;
  status?: string;
  priority?: string;
  isOverdue?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

export interface AnalyticsQueryPlan {
  dimension: AnalyticsDimension;
  metric: AnalyticsMetric;
  chartType: AnalyticsChartType;
  filters: AnalyticsFilterSpec;
  explanation?: string;
  interpretedTokens?: string[];
}

export interface QueryPlanRow {
  label: string;
  value: number;
  count: number;
  resolvedCount: number;
  overdueCount: number;
  reopenCount: number;
  avgResolutionHours: number | null;
  avgCsat: number | null;
  slaCompliancePct: number;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const HOUR_SLOTS = ["00-04", "04-08", "08-12", "12-16", "16-20", "20-24"] as const;

export function buildBaseMatchStage(filters: AnalyticsFilterSpec = {}): Record<string, unknown> {
  const match: Record<string, unknown> = { is_archived: { $ne: true } };
  if (filters.category && filters.category !== "All") match.category = filters.category;
  if (filters.department && filters.department !== "All") match.department = filters.department;
  if (filters.campus_zone && filters.campus_zone !== "All") match.campus_zone = filters.campus_zone;
  if (filters.status && filters.status !== "All") match.status = filters.status;
  if (filters.priority && filters.priority !== "All") match.priority = filters.priority;
  if (typeof filters.isOverdue === "boolean") match.is_overdue = filters.isOverdue;

  if (filters.dateFrom || filters.dateTo) {
    const range: Record<string, string> = {};
    if (filters.dateFrom) range.$gte = filters.dateFrom;
    if (filters.dateTo) range.$lte = filters.dateTo;
    match.date_submitted = range;
  }
  return match;
}

function getSubmittedTimestampMs(c: IComplaint): number {
  const firstHistory = c.history?.[0]?.timestamp;
  if (firstHistory) {
    const t = Date.parse(firstHistory);
    if (Number.isFinite(t)) return t;
  }
  if (c.date_submitted) {
    const t = Date.parse(`${c.date_submitted}T09:00:00.000Z`);
    if (Number.isFinite(t)) return t;
  }
  return Date.now();
}

function computeMttaHours(c: IComplaint): number | null {
  const history = Array.isArray(c.history) ? c.history : [];
  if (history.length < 2) {
    if (c.status === "Pending") return null;
    return 2.0; // Acknowledged tickets without granular 2nd timestamp default to 2h
  }
  const t0 = Date.parse(history[0].timestamp);
  const t1 = Date.parse(history[1].timestamp);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;
  return Math.max(0.2, Math.round(((t1 - t0) / 3_600_000) * 10) / 10);
}

function computeMttrHours(c: IComplaint): number | null {
  if (c.status !== "Resolved" || !c.resolution_date || !c.date_submitted) return null;
  const start = Date.parse(c.date_submitted);
  const end = Date.parse(c.resolution_date);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(1, Math.round(((end - start) / 3_600_000) * 10) / 10);
}

function getAgeBucket(ageHours: number): string {
  if (ageHours <= 24) return "0-24h";
  if (ageHours <= 72) return "1-3d";
  if (ageHours <= 168) return "3-7d";
  if (ageHours <= 336) return "7-14d";
  return "14d+";
}

function getHourSlot(hour: number): string {
  const idx = Math.min(5, Math.max(0, Math.floor(hour / 4)));
  return HOUR_SLOTS[idx];
}

function getSemesterLabel(dateStr?: string): string {
  const clean = String(dateStr || "");
  if (!/^\d{4}-\d{2}/.test(clean)) return "2026 Fall";
  const year = clean.slice(0, 4);
  const month = Number(clean.slice(5, 7));
  return month <= 6 ? `${year} Spring` : `${year} Fall`;
}

/**
 * Computes the complete Enterprise Analytics Dashboard using MongoDB aggregation pipelines
 * (backed by compound indexes) combined with fine-grained MTTR/MTTA, backlog ageing,
 * heatmaps, SLA funnel, escalation waterfall, and cohort comparisons.
 */
export async function computeEnterpriseDashboard(
  filters: AnalyticsFilterSpec = {},
  nowMs = Date.now()
) {
  const match = buildBaseMatchStage(filters);

  // Use MongoDB $facet aggregation pipeline for indexed group summaries
  const [facetResult] = await Complaint.aggregate<{
    byCategoryZone: Array<{
      _id: { category: string; campus_zone: string };
      count: number;
      overdue: number;
    }>;
    byDepartment: Array<{
      _id: string;
      total: number;
      resolved: number;
      overdue: number;
      reopens: number;
      avgRating: number | null;
    }>;
    byStatus: Array<{ _id: string; count: number }>;
  }>([
    { $match: match },
    {
      $facet: {
        byCategoryZone: [
          {
            $group: {
              _id: {
                category: { $ifNull: ["$category", "Other"] },
                campus_zone: { $ifNull: ["$campus_zone", "Main Campus"] },
              },
              count: { $sum: 1 },
              overdue: { $sum: { $cond: ["$is_overdue", 1, 0] } },
            },
          },
          { $sort: { count: -1 } },
        ],
        byDepartment: [
          {
            $group: {
              _id: { $ifNull: ["$department", "General"] },
              total: { $sum: 1 },
              resolved: { $sum: { $cond: [{ $eq: ["$status", "Resolved"] }, 1, 0] } },
              overdue: { $sum: { $cond: ["$is_overdue", 1, 0] } },
              reopens: { $sum: { $ifNull: ["$reopen_count", 0] } },
              avgRating: { $avg: "$rating" },
            },
          },
          { $sort: { total: -1 } },
        ],
        byStatus: [
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ],
      },
    },
  ]);

  const tickets = await Complaint.find(match).lean();
  const total = tickets.length;

  // 1. MTTR & MTTA
  const mttrList = tickets.map(computeMttrHours).filter((v): v is number => v !== null);
  const mttaList = tickets.map(computeMttaHours).filter((v): v is number => v !== null);
  const mttrHours =
    mttrList.length > 0
      ? Math.round((mttrList.reduce((s, n) => s + n, 0) / mttrList.length) * 10) / 10
      : 0;
  const mttaHours =
    mttaList.length > 0
      ? Math.round((mttaList.reduce((s, n) => s + n, 0) / mttaList.length) * 10) / 10
      : 0;

  // 2. Backlog Ageing (open tickets)
  const ageBuckets = new Map<string, number>([
    ["0-24h", 0],
    ["1-3d", 0],
    ["3-7d", 0],
    ["7-14d", 0],
    ["14d+", 0],
  ]);
  for (const t of tickets) {
    if (t.status === "Resolved") continue;
    const ageHours = Math.max(0, (nowMs - getSubmittedTimestampMs(t)) / 3_600_000);
    const bucket = getAgeBucket(ageHours);
    ageBuckets.set(bucket, (ageBuckets.get(bucket) || 0) + 1);
  }
  const backlogAgeing = Array.from(ageBuckets.entries()).map(([bucket, count]) => ({
    bucket,
    count,
  }));

  // 3. Category x Campus Zone Heatmap (from MongoDB $facet)
  const categoryZoneHeatmap = (facetResult?.byCategoryZone || []).map((row) => ({
    category: row._id.category,
    campus_zone: row._id.campus_zone,
    count: row.count,
    overdue: row.overdue,
  }));

  // 4. Hourly x Day-of-Week Patterns
  const dayHourCounts = new Map<string, number>();
  for (const t of tickets) {
    const d = new Date(getSubmittedTimestampMs(t));
    const day = DAY_NAMES[d.getUTCDay()];
    const slot = getHourSlot(d.getUTCHours());
    const key = `${day}|${slot}`;
    dayHourCounts.set(key, (dayHourCounts.get(key) || 0) + 1);
  }
  const hourlyDayPattern: Array<{ dayOfWeek: string; hourSlot: string; count: number }> = [];
  for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    for (const slot of HOUR_SLOTS) {
      hourlyDayPattern.push({
        dayOfWeek: day,
        hourSlot: slot,
        count: dayHourCounts.get(`${day}|${slot}`) || 0,
      });
    }
  }

  // 5. SLA Funnel
  const acknowledged = tickets.filter((t) => (t.history?.length || 0) > 1 || t.status !== "Pending").length;
  const assigned = tickets.filter((t) => Boolean(t.assigned_to)).length;
  const inProgressOrResolved = tickets.filter((t) =>
    ["In Progress", "Escalated", "Resolved"].includes(t.status)
  ).length;
  const resolvedWithinSla = tickets.filter((t) => t.status === "Resolved" && !t.is_overdue).length;
  const slaFunnel = [
    { stage: "Filed", count: total, pct: 100 },
    { stage: "Acknowledged", count: acknowledged, pct: total ? Math.round((acknowledged / total) * 100) : 0 },
    { stage: "Assigned", count: assigned, pct: total ? Math.round((assigned / total) * 100) : 0 },
    {
      stage: "Active / Resolved",
      count: inProgressOrResolved,
      pct: total ? Math.round((inProgressOrResolved / total) * 100) : 0,
    },
    {
      stage: "Resolved Within SLA",
      count: resolvedWithinSla,
      pct: total ? Math.round((resolvedWithinSla / total) * 100) : 0,
    },
  ];

  // 6. Escalation Waterfall
  const tier0Resolved = tickets.filter(
    (t) => t.status === "Resolved" && Number(t.escalation_tier || 0) === 0
  ).length;
  const tier1Escalated = tickets.filter(
    (t) => Number(t.escalation_tier || 0) === 1 || t.status === "Escalated"
  ).length;
  const tier2Plus = tickets.filter((t) => Number(t.escalation_tier || 0) >= 2).length;
  const reopenedCount = tickets.filter((t) => Number(t.reopen_count || 0) > 0).length;
  const overdueOpen = tickets.filter((t) => t.status !== "Resolved" && t.is_overdue).length;
  const escalationWaterfall = [
    { step: "Total Filed", value: total, kind: "base" },
    { step: "Resolved Tier 0", value: tier0Resolved, kind: "positive" },
    { step: "Escalated Tier 1 (HOD)", value: tier1Escalated, kind: "warning" },
    { step: "Escalated Tier 2+ (Admin)", value: tier2Plus, kind: "danger" },
    { step: "Reopened", value: reopenedCount, kind: "warning" },
    { step: "Open Overdue", value: overdueOpen, kind: "danger" },
  ];

  // 7. Cohort Comparisons: Department vs Department & Semester vs Semester
  const departmentCohorts = (facetResult?.byDepartment || []).map((row) => {
    const deptTickets = tickets.filter((t) => (t.department || "General") === row._id);
    const deptMttr = deptTickets.map(computeMttrHours).filter((v): v is number => v !== null);
    const slaPct = row.total ? Math.round(((row.total - row.overdue) / row.total) * 100) : 100;
    return {
      department: row._id,
      total: row.total,
      resolved: row.resolved,
      open: row.total - row.resolved,
      overdue: row.overdue,
      reopens: row.reopens,
      slaCompliancePct: slaPct,
      avgCsat: row.avgRating ? Math.round(row.avgRating * 100) / 100 : null,
      mttrHours:
        deptMttr.length > 0
          ? Math.round((deptMttr.reduce((s, n) => s + n, 0) / deptMttr.length) * 10) / 10
          : null,
    };
  });

  const semMap = new Map<string, IComplaint[]>();
  for (const t of tickets) {
    const sem = getSemesterLabel(t.date_submitted);
    const list = semMap.get(sem) || [];
    list.push(t);
    semMap.set(sem, list);
  }
  const semesterCohorts = Array.from(semMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([semester, list]) => {
      const resolved = list.filter((i) => i.status === "Resolved").length;
      const overdue = list.filter((i) => i.is_overdue).length;
      const ratings = list
        .map((i) => i.survey?.overall ?? i.rating)
        .filter((v): v is number => typeof v === "number");
      const mList = list.map(computeMttrHours).filter((v): v is number => v !== null);
      return {
        semester,
        total: list.length,
        resolved,
        resolutionRatePct: list.length ? Math.round((resolved / list.length) * 100) : 0,
        slaCompliancePct: list.length ? Math.round(((list.length - overdue) / list.length) * 100) : 100,
        avgCsat:
          ratings.length > 0
            ? Math.round((ratings.reduce((s, n) => s + n, 0) / ratings.length) * 100) / 100
            : null,
        mttrHours:
          mList.length > 0
            ? Math.round((mList.reduce((s, n) => s + n, 0) / mList.length) * 10) / 10
            : null,
      };
    });

  const slaCompliantCount = tickets.filter((t) => !t.is_overdue).length;

  return {
    generatedAt: new Date(nowMs).toISOString(),
    kpis: {
      total,
      open: tickets.filter((t) => t.status !== "Resolved").length,
      resolved: tickets.filter((t) => t.status === "Resolved").length,
      overdue: tickets.filter((t) => t.is_overdue).length,
      mttrHours,
      mttaHours,
      slaCompliancePct: total ? Math.round((slaCompliantCount / total) * 100) : 100,
    },
    backlogAgeing,
    categoryZoneHeatmap,
    hourlyDayPattern,
    slaFunnel,
    escalationWaterfall,
    cohorts: {
      departmentVsDepartment: departmentCohorts,
      semesterVsSemester: semesterCohorts,
    },
  };
}

/**
 * Executes a validated AnalyticsQueryPlan via MongoDB aggregation pipeline (never raw LLM queries).
 */
export async function executeAnalyticsQueryPlan(plan: AnalyticsQueryPlan): Promise<{
  plan: AnalyticsQueryPlan;
  rows: QueryPlanRow[];
  totalMatched: number;
}> {
  const match = buildBaseMatchStage(plan.filters);

  // Strictly allowlisted group key expressions
  const groupKeyExprMap: Record<AnalyticsDimension, unknown> = {
    category: { $ifNull: ["$category", "Other"] },
    department: { $ifNull: ["$department", "General"] },
    campus_zone: { $ifNull: ["$campus_zone", "Main Campus"] },
    status: { $ifNull: ["$status", "Pending"] },
    priority: { $ifNull: ["$priority", "Medium"] },
    assigned_to: { $ifNull: ["$assigned_to", "Unassigned"] },
    month: { $substrBytes: [{ $ifNull: ["$date_submitted", "2026-12"] }, 0, 7] },
  };

  const groupId = groupKeyExprMap[plan.dimension] || groupKeyExprMap.category;

  const aggRows = await Complaint.aggregate<{
    _id: string;
    count: number;
    resolvedCount: number;
    overdueCount: number;
    reopenCount: number;
    avgRating: number | null;
    dates: Array<{ sub: string; res: string | null; status: string }>;
  }>([
    { $match: match },
    {
      $group: {
        _id: groupId,
        count: { $sum: 1 },
        resolvedCount: { $sum: { $cond: [{ $eq: ["$status", "Resolved"] }, 1, 0] } },
        overdueCount: { $sum: { $cond: ["$is_overdue", 1, 0] } },
        reopenCount: { $sum: { $ifNull: ["$reopen_count", 0] } },
        avgRating: { $avg: "$rating" },
        dates: {
          $push: {
            sub: "$date_submitted",
            res: "$resolution_date",
            status: "$status",
          },
        },
      },
    },
    { $sort: { count: -1 } },
    { $limit: 40 },
  ]);

  const rows: QueryPlanRow[] = aggRows.map((r) => {
    const resHours: number[] = [];
    for (const d of r.dates || []) {
      if (d.status === "Resolved" && d.sub && d.res) {
        const s = Date.parse(d.sub);
        const e = Date.parse(d.res);
        if (Number.isFinite(s) && Number.isFinite(e)) {
          resHours.push(Math.max(1, (e - s) / 3_600_000));
        }
      }
    }
    const avgResolutionHours =
      resHours.length > 0
        ? Math.round((resHours.reduce((a, b) => a + b, 0) / resHours.length) * 10) / 10
        : null;
    const avgCsat = r.avgRating ? Math.round(r.avgRating * 100) / 100 : null;
    const slaCompliancePct = r.count ? Math.round(((r.count - r.overdueCount) / r.count) * 100) : 100;

    let value = r.count;
    if (plan.metric === "avg_resolution_hours") value = avgResolutionHours ?? 0;
    else if (plan.metric === "avg_csat") value = avgCsat ?? 0;
    else if (plan.metric === "sla_compliance_pct") value = slaCompliancePct;
    else if (plan.metric === "overdue_count") value = r.overdueCount;
    else if (plan.metric === "reopen_count") value = r.reopenCount;

    return {
      label: String(r._id || "Unknown"),
      value,
      count: r.count,
      resolvedCount: r.resolvedCount,
      overdueCount: r.overdueCount,
      reopenCount: r.reopenCount,
      avgResolutionHours,
      avgCsat,
      slaCompliancePct,
    };
  });

  if (plan.dimension === "month") {
    rows.sort((a, b) => a.label.localeCompare(b.label));
  } else {
    rows.sort((a, b) => b.value - a.value);
  }

  const totalMatched = rows.reduce((s, r) => s + r.count, 0);
  return { plan, rows, totalMatched };
}

export interface DrilldownQuery extends AnalyticsFilterSpec {
  ageBucket?: string;
  dayOfWeek?: string;
  hourSlot?: string;
  month?: string;
  semester?: string;
  escalationTier?: number;
  assigned_to?: string;
  limit?: number;
}

export async function fetchDrilldownTickets(
  query: DrilldownQuery,
  viewer?: ViewerIdentity | null,
  nowMs = Date.now()
) {
  const match = buildBaseMatchStage(query);
  if (query.assigned_to) match.assigned_to = query.assigned_to;
  if (query.month && /^\d{4}-\d{2}$/.test(query.month)) {
    match.date_submitted = { $regex: `^${query.month}` };
  }
  if (typeof query.escalationTier === "number") {
    match.escalation_tier = query.escalationTier;
  }

  const raw = await Complaint.find(match).sort({ date_submitted: -1 }).limit(200).lean();
  const filtered = raw.filter((t) => {
    if (!canViewerAccessConfidential(t, viewer)) return false;
    if (query.ageBucket) {
      if (t.status === "Resolved") return false;
      const ageHours = Math.max(0, (nowMs - getSubmittedTimestampMs(t)) / 3_600_000);
      if (getAgeBucket(ageHours) !== query.ageBucket) return false;
    }
    if (query.dayOfWeek || query.hourSlot) {
      const d = new Date(getSubmittedTimestampMs(t));
      if (query.dayOfWeek && DAY_NAMES[d.getUTCDay()] !== query.dayOfWeek) return false;
      if (query.hourSlot && getHourSlot(d.getUTCHours()) !== query.hourSlot) return false;
    }
    if (query.semester && getSemesterLabel(t.date_submitted) !== query.semester) {
      return false;
    }
    return true;
  });

  const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
  return {
    total: filtered.length,
    tickets: filtered.slice(0, limit).map((t) => redactComplaintForViewer(t, viewer)),
  };
}
