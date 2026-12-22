import { z } from "zod";

const dimensionEnum = z.enum([
  "category",
  "department",
  "campus_zone",
  "status",
  "priority",
  "assigned_to",
  "month",
]);

const metricEnum = z.enum([
  "count",
  "avg_resolution_hours",
  "avg_csat",
  "sla_compliance_pct",
  "overdue_count",
  "reopen_count",
]);

const chartTypeEnum = z.enum(["bar", "line", "area", "pie", "table"]);

const isoDateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format")
  .optional();

export const analyticsFiltersSchema = z.object({
  category: z.string().trim().max(80).optional(),
  department: z.string().trim().max(100).optional(),
  campus_zone: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  priority: z.string().trim().max(30).optional(),
  isOverdue: z.boolean().optional(),
  dateFrom: isoDateStr,
  dateTo: isoDateStr,
});

export const dashboardQuerySchema = z.object({
  category: z.string().trim().max(80).optional(),
  department: z.string().trim().max(100).optional(),
  campus_zone: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  priority: z.string().trim().max(30).optional(),
  isOverdue: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  dateFrom: isoDateStr,
  dateTo: isoDateStr,
});

export const forecastQuerySchema = z.object({
  category: z.string().trim().max(80).optional(),
  horizonDays: z.coerce.number().int().min(3).max(60).optional(),
  historyDays: z.coerce.number().int().min(7).max(180).optional(),
});

export const drilldownQuerySchema = z.object({
  category: z.string().trim().max(80).optional(),
  department: z.string().trim().max(100).optional(),
  campus_zone: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  priority: z.string().trim().max(30).optional(),
  isOverdue: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  dateFrom: isoDateStr,
  dateTo: isoDateStr,
  ageBucket: z.enum(["0-24h", "1-3d", "3-7d", "7-14d", "14d+"]).optional(),
  dayOfWeek: z.enum(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).optional(),
  hourSlot: z.enum(["00-04", "04-08", "08-12", "12-16", "16-20", "20-24"]).optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  semester: z.string().trim().max(40).optional(),
  escalationTier: z.coerce.number().int().min(0).max(5).optional(),
  assigned_to: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const nlAnalyticsQuerySchema = z.object({
  question: z.string().trim().min(3, "Question must be at least 3 characters").max(400),
});

export const previewCustomReportSchema = z.object({
  dimension: dimensionEnum,
  metric: metricEnum,
  chartType: chartTypeEnum.default("bar"),
  filters: analyticsFiltersSchema.default({}),
});

export const reportScheduleSchema = z.object({
  enabled: z.boolean().default(false),
  frequency: z.enum(["weekly", "monthly"]).default("weekly"),
  dayOfWeek: z.number().int().min(0).max(6).default(1),
  dayOfMonth: z.number().int().min(1).max(28).default(1),
  hourUtc: z.number().int().min(0).max(23).default(8),
  format: z.enum(["pdf", "excel", "csv"]).default("pdf"),
  recipients: z.array(z.string().trim().email()).max(25).default([]),
});

export const createSavedReportSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(500).default(""),
  dimension: dimensionEnum,
  metric: metricEnum,
  chartType: chartTypeEnum.default("bar"),
  filters: analyticsFiltersSchema.default({}),
  isShared: z.boolean().default(false),
  schedule: reportScheduleSchema.optional(),
});

export const updateSavedReportSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(500).optional(),
  dimension: dimensionEnum.optional(),
  metric: metricEnum.optional(),
  chartType: chartTypeEnum.optional(),
  filters: analyticsFiltersSchema.optional(),
  isShared: z.boolean().optional(),
  schedule: reportScheduleSchema.optional(),
});

export const reportIdParamsSchema = z.object({
  reportId: z.string().trim().min(2).max(64),
});

export const cloneReportSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  isShared: z.boolean().optional(),
});

export const runScheduleNowSchema = z.object({
  recipients: z.array(z.string().trim().email()).max(25).optional(),
  format: z.enum(["pdf", "excel", "csv"]).optional(),
});

export type DashboardQueryDto = z.infer<typeof dashboardQuerySchema>;
export type ForecastQueryDto = z.infer<typeof forecastQuerySchema>;
export type DrilldownQueryDto = z.infer<typeof drilldownQuerySchema>;
export type NlAnalyticsQueryDto = z.infer<typeof nlAnalyticsQuerySchema>;
export type PreviewCustomReportDto = z.infer<typeof previewCustomReportSchema>;
export type CreateSavedReportDto = z.infer<typeof createSavedReportSchema>;
export type UpdateSavedReportDto = z.infer<typeof updateSavedReportSchema>;
export type CloneReportDto = z.infer<typeof cloneReportSchema>;
export type RunScheduleNowDto = z.infer<typeof runScheduleNowSchema>;
