import crypto from "crypto";
import fs from "fs";
import path from "path";
import express, { type Request, type Response } from "express";
import { SavedAnalyticsReport } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  cloneReportSchema,
  createSavedReportSchema,
  dashboardQuerySchema,
  drilldownQuerySchema,
  forecastQuerySchema,
  nlAnalyticsQuerySchema,
  previewCustomReportSchema,
  reportIdParamsSchema,
  runScheduleNowSchema,
  updateSavedReportSchema,
  type CloneReportDto,
  type CreateSavedReportDto,
  type DashboardQueryDto,
  type DrilldownQueryDto,
  type ForecastQueryDto,
  type NlAnalyticsQueryDto,
  type PreviewCustomReportDto,
  type RunScheduleNowDto,
  type UpdateSavedReportDto,
} from "../schemas/analyticsSchemas";
import {
  computeEnterpriseDashboard,
  computeNextRunIso,
  executeAnalyticsQueryPlan,
  fetchDrilldownTickets,
  forecastComplaintVolume,
  parseNaturalLanguageToQueryPlan,
  renderPrometheusMetrics,
  runDueScheduledReports,
  runScheduledAnalyticsReport,
} from "../services/analytics";
import { ForbiddenError, NotFoundError } from "../utils/errors";
import { authenticateOptional, requireAuth, requireRoles } from "../utils/security";

const router = express.Router();

const STAFF_ANALYTICS_ROLES = [
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
];

const ADMIN_HOD_ROLES = ["HOD", "Administrator", "Super Administrator"];

function generateReportId(): string {
  return `RPT-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function loadGrafanaDashboardJson(): Record<string, unknown> {
  const candidates = [
    path.resolve(__dirname, "..", "..", "..", "monitoring", "grafana", "campus-cms-analytics-dashboard.json"),
    path.resolve(__dirname, "..", "..", "..", "..", "monitoring", "grafana", "campus-cms-analytics-dashboard.json"),
    path.resolve(process.cwd(), "monitoring", "grafana", "campus-cms-analytics-dashboard.json"),
    path.resolve(process.cwd(), "..", "monitoring", "grafana", "campus-cms-analytics-dashboard.json"),
    path.resolve(process.cwd(), "..", "..", "monitoring", "grafana", "campus-cms-analytics-dashboard.json"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const raw = fs.readFileSync(candidate, "utf-8");
      return JSON.parse(raw) as Record<string, unknown>;
    }
  }

  return {
    title: "Campus CMS — Enterprise Analytics & SLA Observability",
    uid: "campus-cms-analytics-v49",
    schemaVersion: 39,
    tags: ["campus-cms", "analytics", "prometheus"],
    panels: [
      {
        id: 1,
        type: "stat",
        title: "Total Complaints",
        targets: [{ expr: "cms_complaints_total", refId: "A" }],
      },
      {
        id: 2,
        type: "gauge",
        title: "SLA Compliance %",
        targets: [{ expr: "cms_sla_compliance_percent", refId: "A" }],
      },
    ],
  };
}

// ===============================
// 1. INTERACTIVE ENTERPRISE DASHBOARD
// ===============================

router.get(
  "/dashboard",
  requireDatabase,
  authenticateOptional,
  validate({ query: dashboardQuerySchema }),
  async (req: Request, res: Response) => {
    const q = req.query as unknown as DashboardQueryDto;
    const dashboard = await computeEnterpriseDashboard({
      category: q.category,
      department: q.department,
      campus_zone: q.campus_zone,
      status: q.status,
      priority: q.priority,
      isOverdue: q.isOverdue,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
    });
    res.json(dashboard);
  }
);

// ===============================
// 2. TIME-SERIES FORECASTING & STAFFING
// ===============================

router.get(
  "/forecast",
  requireDatabase,
  authenticateOptional,
  validate({ query: forecastQuerySchema }),
  async (req: Request, res: Response) => {
    const q = req.query as unknown as ForecastQueryDto;
    const forecast = await forecastComplaintVolume({
      category: q.category || "All",
      horizonDays: q.horizonDays ?? 14,
      historyDays: q.historyDays ?? 30,
    });
    res.json(forecast);
  }
);

// ===============================
// 3. CHART DRILL-DOWN TO UNDERLYING TICKETS
// ===============================

router.get(
  "/drilldown",
  requireDatabase,
  authenticateOptional,
  validate({ query: drilldownQuerySchema }),
  async (req: Request, res: Response) => {
    const q = req.query as unknown as DrilldownQueryDto;
    const result = await fetchDrilldownTickets(
      {
        category: q.category,
        department: q.department,
        campus_zone: q.campus_zone,
        status: q.status,
        priority: q.priority,
        isOverdue: q.isOverdue,
        dateFrom: q.dateFrom,
        dateTo: q.dateTo,
        ageBucket: q.ageBucket,
        dayOfWeek: q.dayOfWeek,
        hourSlot: q.hourSlot,
        month: q.month,
        semester: q.semester,
        escalationTier: q.escalationTier,
        assigned_to: q.assigned_to,
        limit: q.limit,
      },
      req.user || null
    );
    res.json(result);
  }
);

// ===============================
// 4. NATURAL-LANGUAGE ANALYTICS (SAFE QUERY PLAN AST)
// ===============================

router.post(
  "/nl-query",
  requireDatabase,
  authenticateOptional,
  validate({ body: nlAnalyticsQuerySchema }),
  async (req: Request, res: Response) => {
    const { question } = req.body as NlAnalyticsQueryDto;
    const plan = parseNaturalLanguageToQueryPlan(question);
    const executed = await executeAnalyticsQueryPlan(plan);
    res.json({
      question,
      safeQueryPlan: executed.plan,
      rows: executed.rows,
      totalMatched: executed.totalMatched,
    });
  }
);

// ===============================
// 5. NO-CODE CUSTOM REPORT BUILDER (PREVIEW / CRUD / SHARE / CLONE)
// ===============================

router.post(
  "/reports/preview",
  requireDatabase,
  authenticateOptional,
  validate({ body: previewCustomReportSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as PreviewCustomReportDto;
    const result = await executeAnalyticsQueryPlan({
      dimension: body.dimension,
      metric: body.metric,
      chartType: body.chartType,
      filters: body.filters,
    });
    res.json(result);
  }
);

router.get(
  "/reports",
  requireDatabase,
  authenticateOptional,
  async (req: Request, res: Response) => {
    const user = req.user;
    const isAdmin =
      user && (user.role === "Administrator" || user.role === "Super Administrator");
    const reports = isAdmin
      ? await SavedAnalyticsReport.find({}).sort({ updatedAt: -1 }).lean()
      : user
        ? await SavedAnalyticsReport.find({
            $or: [{ isShared: true }, { createdByEmail: user.email }],
          })
            .sort({ updatedAt: -1 })
            .lean()
        : await SavedAnalyticsReport.find({ isShared: true }).sort({ updatedAt: -1 }).lean();

    res.json({ reports });
  }
);

router.post(
  "/reports",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ANALYTICS_ROLES),
  validate({ body: createSavedReportSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateSavedReportDto;
    const user = req.user!;
    const sched = body.schedule;
    const nextRunAt =
      sched?.enabled
        ? computeNextRunIso(sched.frequency, sched.dayOfWeek, sched.dayOfMonth, sched.hourUtc)
        : null;

    const created = await SavedAnalyticsReport.create({
      report_id: generateReportId(),
      name: body.name,
      description: body.description,
      dimension: body.dimension,
      metric: body.metric,
      chartType: body.chartType,
      filters: body.filters,
      isShared: body.isShared,
      createdBy: user.name,
      createdByEmail: user.email,
      schedule: sched
        ? {
            enabled: sched.enabled,
            frequency: sched.frequency,
            dayOfWeek: sched.dayOfWeek,
            dayOfMonth: sched.dayOfMonth,
            hourUtc: sched.hourUtc,
            format: sched.format,
            recipients: sched.recipients,
            lastRunAt: null,
            nextRunAt,
          }
        : undefined,
    });

    res.status(201).json({ report: created });
  }
);

router.patch(
  "/reports/:reportId",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ANALYTICS_ROLES),
  validate({ params: reportIdParamsSchema, body: updateSavedReportSchema }),
  async (req: Request, res: Response) => {
    const { reportId } = req.params as { reportId: string };
    const body = req.body as UpdateSavedReportDto;
    const user = req.user!;

    const existing = await SavedAnalyticsReport.findOne({ report_id: reportId });
    if (!existing) throw new NotFoundError(`Report ${reportId} not found`);

    const isAdmin = user.role === "Administrator" || user.role === "Super Administrator";
    if (!isAdmin && existing.createdByEmail !== user.email) {
      throw new ForbiddenError("Only the report creator or an administrator can edit this report");
    }

    if (body.name !== undefined) existing.name = body.name;
    if (body.description !== undefined) existing.description = body.description;
    if (body.dimension !== undefined) existing.dimension = body.dimension;
    if (body.metric !== undefined) existing.metric = body.metric;
    if (body.chartType !== undefined) existing.chartType = body.chartType;
    if (body.filters !== undefined) existing.filters = body.filters;
    if (body.isShared !== undefined) existing.isShared = body.isShared;
    if (body.schedule !== undefined) {
      const s = body.schedule;
      existing.schedule = {
        enabled: s.enabled,
        frequency: s.frequency,
        dayOfWeek: s.dayOfWeek,
        dayOfMonth: s.dayOfMonth,
        hourUtc: s.hourUtc,
        format: s.format,
        recipients: s.recipients,
        lastRunAt: existing.schedule?.lastRunAt ?? null,
        nextRunAt: s.enabled
          ? computeNextRunIso(s.frequency, s.dayOfWeek, s.dayOfMonth, s.hourUtc)
          : null,
      };
    }

    await existing.save();
    res.json({ report: existing });
  }
);

router.delete(
  "/reports/:reportId",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ANALYTICS_ROLES),
  validate({ params: reportIdParamsSchema }),
  async (req: Request, res: Response) => {
    const { reportId } = req.params as { reportId: string };
    const user = req.user!;

    const existing = await SavedAnalyticsReport.findOne({ report_id: reportId });
    if (!existing) throw new NotFoundError(`Report ${reportId} not found`);

    const isAdmin = user.role === "Administrator" || user.role === "Super Administrator";
    if (!isAdmin && existing.createdByEmail !== user.email) {
      throw new ForbiddenError("Only the report creator or an administrator can delete this report");
    }

    await SavedAnalyticsReport.deleteOne({ report_id: reportId });
    res.json({ deleted: true, reportId });
  }
);

router.post(
  "/reports/:reportId/clone",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ANALYTICS_ROLES),
  validate({ params: reportIdParamsSchema, body: cloneReportSchema }),
  async (req: Request, res: Response) => {
    const { reportId } = req.params as { reportId: string };
    const body = req.body as CloneReportDto;
    const user = req.user!;

    const source = await SavedAnalyticsReport.findOne({ report_id: reportId }).lean();
    if (!source) throw new NotFoundError(`Report ${reportId} not found`);

    const cloned = await SavedAnalyticsReport.create({
      report_id: generateReportId(),
      name: body.name || `${source.name} (Copy)`,
      description: source.description,
      dimension: source.dimension,
      metric: source.metric,
      chartType: source.chartType,
      filters: source.filters || {},
      isShared: body.isShared ?? false,
      createdBy: user.name,
      createdByEmail: user.email,
      clonedFrom: source.report_id,
      schedule: {
        enabled: false,
        frequency: source.schedule?.frequency || "weekly",
        dayOfWeek: source.schedule?.dayOfWeek ?? 1,
        dayOfMonth: source.schedule?.dayOfMonth ?? 1,
        hourUtc: source.schedule?.hourUtc ?? 8,
        format: source.schedule?.format || "pdf",
        recipients: source.schedule?.recipients || [],
        lastRunAt: null,
        nextRunAt: null,
      },
    });

    res.status(201).json({ report: cloned });
  }
);

// ===============================
// 6. SCHEDULED REPORTS (ON-DEMAND & CRON SWEEP)
// ===============================

router.post(
  "/reports/:reportId/run-schedule",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_HOD_ROLES),
  validate({ params: reportIdParamsSchema, body: runScheduleNowSchema }),
  async (req: Request, res: Response) => {
    const { reportId } = req.params as { reportId: string };
    const body = req.body as RunScheduleNowDto;
    const report = await SavedAnalyticsReport.findOne({ report_id: reportId });
    if (!report) throw new NotFoundError(`Report ${reportId} not found`);

    const delivery = await runScheduledAnalyticsReport(report, {
      overrideRecipients: body.recipients,
      formatOverride: body.format,
    });
    res.json({ delivery });
  }
);

router.post(
  "/schedules/run-due",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_HOD_ROLES),
  async (_req: Request, res: Response) => {
    const deliveries = await runDueScheduledReports();
    res.json({ executedCount: deliveries.length, deliveries });
  }
);

// ===============================
// 7. PROMETHEUS & GRAFANA OBSERVABILITY
// ===============================

router.get("/prometheus", async (_req: Request, res: Response) => {
  const payload = await renderPrometheusMetrics();
  res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(payload);
});

router.get("/grafana-dashboard", (_req: Request, res: Response) => {
  const dashboard = loadGrafanaDashboardJson();
  res.json(dashboard);
});

export default router;
