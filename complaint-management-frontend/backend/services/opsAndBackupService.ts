import os from "os";
import type { NextFunction, Request, Response } from "express";
import type { DbStatus } from "../config/db";
import { computeSha256 } from "../utils/security";

interface RecentErrorEntry {
  timestamp: string;
  method: string;
  path: string;
  status: number;
}

interface MetricsState {
  startedAt: string;
  totalRequests: number;
  errorRequests: number;
  totalLatencyMs: number;
  statusCounts: Record<"2xx" | "3xx" | "4xx" | "5xx", number>;
  recentErrors: RecentErrorEntry[];
  routeHits: Map<string, number>;
}

export interface OpsMetricsSnapshot {
  startedAt: string;
  uptimeSeconds: number;
  database: DbStatus;
  totalRequests: number;
  errorRequests: number;
  errorRatePercent: number;
  avgLatencyMs: number;
  statusCounts: Record<"2xx" | "3xx" | "4xx" | "5xx", number>;
  recentErrors: RecentErrorEntry[];
  topRoutes: Array<{ route: string; hits: number }>;
  system: {
    platform: NodeJS.Platform;
    cpus: number;
    rssMb: number;
    heapUsedMb: number;
    freeMemMb: number;
  };
}

export interface ComplianceComplaintLike {
  status?: string;
  is_archived?: boolean;
  is_overdue?: boolean;
  is_confidential?: boolean;
  is_emergency?: boolean;
  date_submitted?: string;
  resolution_date?: string | null;
  rating?: number | null;
  survey?: { overall?: number | null } | null;
}

export interface ComplianceBudgetLike {
  allocatedAmount?: number;
  spentAmount?: number;
}

export interface ComplianceReportInput {
  framework?: string;
  complaints?: ComplianceComplaintLike[];
  assets?: unknown[];
  budgets?: ComplianceBudgetLike[];
  appointments?: unknown[];
}

export interface ComplianceReport {
  framework: string;
  generatedAt: string;
  institution: string;
  summary: {
    totalGrievancesRecorded: number;
    resolvedCount: number;
    resolutionRatePercent: number;
    slaCompliancePercent: number;
    avgResolutionHours: number;
    avgStudentSatisfactionOutOf5: number;
    confidentialCasesHandled: number;
    emergencySosIncidents: number;
    counselingAndHodMeetingsHeld: number;
    trackedInfrastructureAssets: number;
    budgetUtilizationPercent: number;
  };
  criterionMapping: string;
}

export interface DrSnapshotPayload {
  complaints?: unknown[];
  knowledgeArticles?: unknown[];
  assets?: unknown[];
  budgets?: unknown[];
  appointments?: unknown[];
  polls?: unknown[];
  [key: string]: unknown;
}

export interface DrSnapshot {
  version: string;
  exportedAt: string;
  checksumSha256: string;
  recordCounts: {
    complaints: number;
    knowledgeArticles: number;
    assets: number;
    budgets: number;
    appointments: number;
    polls: number;
  };
  payload: DrSnapshotPayload;
}

export interface DrSnapshotVerification {
  valid: boolean;
  reason?: string;
}

const metricsState: MetricsState = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  errorRequests: 0,
  totalLatencyMs: 0,
  statusCounts: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
  recentErrors: [],
  routeHits: new Map<string, number>(),
};

export function opsMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    metricsState.totalRequests += 1;
    metricsState.totalLatencyMs += durationMs;

    const bucket = `${Math.floor(res.statusCode / 100)}xx` as keyof MetricsState["statusCounts"];
    if (Object.hasOwn(metricsState.statusCounts, bucket)) {
      metricsState.statusCounts[bucket] += 1;
    }
    const routePath =
      typeof (req.route as { path?: string } | undefined)?.path === "string"
        ? (req.route as { path: string }).path
        : req.path || "/";
    const routeKey = `${req.method} ${req.baseUrl || ""}${routePath}`;
    metricsState.routeHits.set(routeKey, (metricsState.routeHits.get(routeKey) || 0) + 1);

    if (res.statusCode >= 500) {
      metricsState.errorRequests += 1;
      metricsState.recentErrors.unshift({
        timestamp: new Date().toISOString(),
        method: req.method,
        path: req.originalUrl || req.url,
        status: res.statusCode,
      });
      if (metricsState.recentErrors.length > 20) {
        metricsState.recentErrors.pop();
      }
    }
  });
  next();
}

export function getOpsMetricsSnapshot(dbStatus: DbStatus): OpsMetricsSnapshot {
  const avgLatencyMs =
    metricsState.totalRequests > 0
      ? Number((metricsState.totalLatencyMs / metricsState.totalRequests).toFixed(2))
      : 0;
  const mem = process.memoryUsage();
  const topRoutes = Array.from(metricsState.routeHits.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([route, hits]) => ({ route, hits }));

  return {
    startedAt: metricsState.startedAt,
    uptimeSeconds: Math.round(process.uptime()),
    database: dbStatus,
    totalRequests: metricsState.totalRequests,
    errorRequests: metricsState.errorRequests,
    errorRatePercent:
      metricsState.totalRequests > 0
        ? Number(((metricsState.errorRequests / metricsState.totalRequests) * 100).toFixed(2))
        : 0,
    avgLatencyMs,
    statusCounts: metricsState.statusCounts,
    recentErrors: metricsState.recentErrors,
    topRoutes,
    system: {
      platform: os.platform(),
      cpus: os.cpus().length,
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
    },
  };
}

export function buildComplianceReport({
  framework = "NAAC",
  complaints = [],
  assets = [],
  budgets = [],
  appointments = [],
}: ComplianceReportInput): ComplianceReport {
  const active = complaints.filter((c) => !c.is_archived);
  const resolved = active.filter((c) => c.status === "Resolved");
  const slaCompliant = active.filter((c) => !c.is_overdue);
  const ratings = active
    .map((c) => c.survey?.overall ?? c.rating)
    .filter((r): r is number => typeof r === "number" && r >= 1 && r <= 5);

  const avgSatisfaction =
    ratings.length > 0
      ? Number((ratings.reduce((s, r) => s + r, 0) / ratings.length).toFixed(2))
      : 0;

  let resolutionHoursSum = 0;
  let resolutionCount = 0;
  for (const c of resolved) {
    const start = Date.parse(c.date_submitted || "");
    const end = Date.parse(c.resolution_date || "");
    if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
      resolutionHoursSum += Math.max(4, (end - start) / 3600000);
      resolutionCount += 1;
    }
  }

  const totalAllocated = budgets.reduce((s, b) => s + Number(b.allocatedAmount || 0), 0);
  const totalSpent = budgets.reduce((s, b) => s + Number(b.spentAmount || 0), 0);
  const upperFramework = String(framework || "NAAC").toUpperCase();

  return {
    framework: upperFramework,
    generatedAt: new Date().toISOString(),
    institution: "Campus Governance & Quality Assurance Cell",
    summary: {
      totalGrievancesRecorded: active.length,
      resolvedCount: resolved.length,
      resolutionRatePercent: active.length ? Math.round((resolved.length / active.length) * 100) : 100,
      slaCompliancePercent: active.length
        ? Math.round((slaCompliant.length / active.length) * 100)
        : 100,
      avgResolutionHours: resolutionCount ? Math.round(resolutionHoursSum / resolutionCount) : 24,
      avgStudentSatisfactionOutOf5: avgSatisfaction,
      confidentialCasesHandled: active.filter((c) => c.is_confidential).length,
      emergencySosIncidents: active.filter((c) => c.is_emergency).length,
      counselingAndHodMeetingsHeld: appointments.length,
      trackedInfrastructureAssets: assets.length,
      budgetUtilizationPercent:
        totalAllocated > 0 ? Math.round((totalSpent / totalAllocated) * 100) : 0,
    },
    criterionMapping:
      upperFramework === "NAAC"
        ? "Criterion 5.1.4 (Transparent Student Grievance Redressal Mechanism) & Criterion 4.1 (Physical Infrastructure Maintenance)"
        : upperFramework === "NBA"
          ? "Criterion 6 & 9 (Facilities, Technical Support, Safety & Student Feedback Loop)"
          : "IQAC Continuous Quality Improvement & Preventive Campus Governance Register",
  };
}

export function createDrSnapshot(payload: DrSnapshotPayload): DrSnapshot {
  const serialized = JSON.stringify(payload);
  return {
    version: "4.2.0",
    exportedAt: new Date().toISOString(),
    checksumSha256: computeSha256(serialized),
    recordCounts: {
      complaints: (payload.complaints || []).length,
      knowledgeArticles: (payload.knowledgeArticles || []).length,
      assets: (payload.assets || []).length,
      budgets: (payload.budgets || []).length,
      appointments: (payload.appointments || []).length,
      polls: (payload.polls || []).length,
    },
    payload,
  };
}

export function verifyDrSnapshot(
  snapshot: { payload?: unknown; checksumSha256?: string } | null | undefined
): DrSnapshotVerification {
  if (!snapshot || !snapshot.payload || !snapshot.checksumSha256) {
    return { valid: false, reason: "Snapshot missing payload or checksumSha256." };
  }
  const actual = computeSha256(JSON.stringify(snapshot.payload));
  if (actual !== snapshot.checksumSha256) {
    return {
      valid: false,
      reason: "SHA-256 checksum mismatch — snapshot may be tampered or corrupted.",
    };
  }
  return { valid: true };
}
