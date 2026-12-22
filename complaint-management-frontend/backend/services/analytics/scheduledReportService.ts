import crypto from "crypto";
import {
  SavedAnalyticsReport,
  type ISavedAnalyticsReport,
  type SavedAnalyticsReportDocument,
} from "../../models";
import { logger } from "../../utils/logger";
import { sendEmailViaSmtp } from "../notifications/providers";
import {
  computeEnterpriseDashboard,
  executeAnalyticsQueryPlan,
  type AnalyticsFilterSpec,
  type QueryPlanRow,
} from "./aggregationService";

export const DEFAULT_SAVED_ANALYTICS_REPORTS: Array<Partial<ISavedAnalyticsReport>> = [
  {
    report_id: "RPT-DEFAULT-01",
    name: "Weekly Campus Category & SLA Overview",
    description: "Volume, overdue count, and SLA compliance broken down by complaint category.",
    dimension: "category",
    metric: "count",
    chartType: "bar",
    filters: {},
    isShared: true,
    createdBy: "Adithya M (System Admin)",
    createdByEmail: "admin@campus.edu",
    schedule: {
      enabled: true,
      frequency: "weekly",
      dayOfWeek: 1,
      dayOfMonth: 1,
      hourUtc: 8,
      format: "pdf",
      recipients: ["admin@campus.edu", "hod@campus.edu"],
      lastRunAt: null,
      nextRunAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    },
  },
  {
    report_id: "RPT-DEFAULT-02",
    name: "Monthly Department MTTR & Resolution Audit",
    description: "Average resolution hours across campus departments for HOD governance reviews.",
    dimension: "department",
    metric: "avg_resolution_hours",
    chartType: "bar",
    filters: {},
    isShared: true,
    createdBy: "Adithya M (System Admin)",
    createdByEmail: "admin@campus.edu",
    schedule: {
      enabled: true,
      frequency: "monthly",
      dayOfWeek: 1,
      dayOfMonth: 1,
      hourUtc: 7,
      format: "excel",
      recipients: ["hod@campus.edu", "admin@campus.edu"],
      lastRunAt: null,
      nextRunAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    },
  },
];

export function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? "");
  const formulaSafe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildReportCsv(rows: QueryPlanRow[], dimension: string, metric: string): string {
  const header = [
    dimension,
    metric,
    "count",
    "resolvedCount",
    "overdueCount",
    "reopenCount",
    "avgResolutionHours",
    "avgCsat",
    "slaCompliancePct",
  ];
  const lines = [header.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.label,
        row.value,
        row.count,
        row.resolvedCount,
        row.overdueCount,
        row.reopenCount,
        row.avgResolutionHours ?? "",
        row.avgCsat ?? "",
        row.slaCompliancePct,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function computeNextRunIso(
  frequency: "weekly" | "monthly",
  dayOfWeek = 1,
  dayOfMonth = 1,
  hourUtc = 8,
  now = new Date()
): string {
  const next = new Date(now.getTime());
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(Math.min(23, Math.max(0, hourUtc)));

  if (frequency === "monthly") {
    const targetDom = Math.min(28, Math.max(1, dayOfMonth));
    next.setUTCDate(targetDom);
    if (next.getTime() <= now.getTime()) {
      next.setUTCMonth(next.getUTCMonth() + 1);
      next.setUTCDate(targetDom);
    }
    return next.toISOString();
  }

  const targetDow = Math.min(6, Math.max(0, dayOfWeek));
  const diff = (targetDow - next.getUTCDay() + 7) % 7;
  next.setUTCDate(next.getUTCDate() + (diff === 0 && next.getTime() <= now.getTime() ? 7 : diff));
  return next.toISOString();
}

export interface ScheduledReportDeliveryResult {
  reportId: string;
  reportName: string;
  format: "pdf" | "excel" | "csv";
  generatedAt: string;
  rowCount: number;
  recipients: Array<{
    email: string;
    status: "sent" | "failed";
    provider?: string;
    messageId?: string;
    error?: string;
  }>;
  csvPreview: string;
}

export async function runScheduledAnalyticsReport(
  report: SavedAnalyticsReportDocument | ISavedAnalyticsReport,
  options: { overrideRecipients?: string[]; formatOverride?: "pdf" | "excel" | "csv" } = {}
): Promise<ScheduledReportDeliveryResult> {
  const generatedAt = new Date().toISOString();
  const filters: AnalyticsFilterSpec = {
    category: report.filters?.category,
    department: report.filters?.department,
    campus_zone: report.filters?.campus_zone,
    status: report.filters?.status,
    priority: report.filters?.priority,
    isOverdue: report.filters?.isOverdue,
    dateFrom: report.filters?.dateFrom,
    dateTo: report.filters?.dateTo,
  };

  const [queryResult, dashboard] = await Promise.all([
    executeAnalyticsQueryPlan({
      dimension: report.dimension,
      metric: report.metric,
      chartType: report.chartType,
      filters,
    }),
    computeEnterpriseDashboard(filters),
  ]);

  const format = options.formatOverride || report.schedule?.format || "pdf";
  const recipients = (
    options.overrideRecipients && options.overrideRecipients.length > 0
      ? options.overrideRecipients
      : report.schedule?.recipients || []
  )
    .map((e) => e.trim())
    .filter(Boolean);

  const csvContent = buildReportCsv(queryResult.rows, report.dimension, report.metric);

  const rowsHtml = queryResult.rows
    .slice(0, 20)
    .map(
      (r) =>
        `<tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;">${escapeHtml(r.label)}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;">${r.value}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;">${r.count}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;">${r.overdueCount}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;">${r.slaCompliancePct}%</td>
        </tr>`
    )
    .join("");

  const htmlBody = `
    <div style="font-family:system-ui,sans-serif;max-width:680px;margin:0 auto;color:#0f172a;">
      <h2 style="margin-bottom:4px;">Scheduled Analytics Report: ${escapeHtml(report.name)}</h2>
      <p style="color:#475569;margin-top:0;">Format: <strong>${format.toUpperCase()}</strong> · Generated: ${escapeHtml(generatedAt)}</p>
      <p>${escapeHtml(report.description || "")}</p>
      <div style="display:flex;gap:12px;margin:16px 0;padding:12px;background:#f8fafc;border-radius:8px;">
        <div><strong>Total Tickets:</strong> ${dashboard.kpis.total}</div>
        <div><strong>MTTR:</strong> ${dashboard.kpis.mttrHours ?? "N/A"}h</div>
        <div><strong>MTTA:</strong> ${dashboard.kpis.mttaHours ?? "N/A"}h</div>
        <div><strong>SLA Compliance:</strong> ${dashboard.kpis.slaCompliancePct}%</div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;">
            <th style="padding:6px 10px;">${escapeHtml(report.dimension)}</th>
            <th style="padding:6px 10px;">${escapeHtml(report.metric)}</th>
            <th style="padding:6px 10px;">Count</th>
            <th style="padding:6px 10px;">Overdue</th>
            <th style="padding:6px 10px;">SLA %</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p style="font-size:12px;color:#64748b;margin-top:16px;">Campus CMS Analytics Suite · Automated ${escapeHtml(report.schedule?.frequency || "weekly")} report</p>
    </div>
  `.trim();

  const textBody = [
    `Scheduled Analytics Report: ${report.name} (${format.toUpperCase()})`,
    `Generated: ${generatedAt}`,
    `Total: ${dashboard.kpis.total} | MTTR: ${dashboard.kpis.mttrHours ?? "N/A"}h | MTTA: ${dashboard.kpis.mttaHours ?? "N/A"}h | SLA: ${dashboard.kpis.slaCompliancePct}%`,
    "",
    csvContent,
  ].join("\n");

  const deliveryResults: ScheduledReportDeliveryResult["recipients"] = [];

  for (const recipientEmail of recipients) {
    const deliveryId = `RPT-DLV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    try {
      const sent = await sendEmailViaSmtp({
        deliveryId,
        eventType: "digest",
        channel: "Email",
        templateKey: "scheduled_analytics_report",
        language: "en",
        recipientEmail,
        recipientPhone: "",
        recipientRole: "HOD",
        recipientName: recipientEmail,
        ticketId: report.report_id,
        subject: `[Campus CMS ${format.toUpperCase()} Report] ${report.name}`,
        textBody,
        htmlBody,
        smsBody: "",
        pushTitle: report.name,
        pushBody: `Scheduled ${format.toUpperCase()} report ready`,
      });
      deliveryResults.push({
        email: recipientEmail,
        status: "sent",
        provider: sent.provider,
        messageId: sent.providerMessageId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error({ reportId: report.report_id, recipientEmail, err }, "Scheduled analytics email failed");
      deliveryResults.push({
        email: recipientEmail,
        status: "failed",
        error: message,
      });
    }
  }

  const nextRunAt = computeNextRunIso(
    report.schedule?.frequency || "weekly",
    report.schedule?.dayOfWeek ?? 1,
    report.schedule?.dayOfMonth ?? 1,
    report.schedule?.hourUtc ?? 8
  );

  await SavedAnalyticsReport.updateOne(
    { report_id: report.report_id },
    {
      $set: {
        "schedule.lastRunAt": generatedAt,
        "schedule.nextRunAt": nextRunAt,
      },
    }
  );

  return {
    reportId: report.report_id,
    reportName: report.name,
    format,
    generatedAt,
    rowCount: queryResult.rows.length,
    recipients: deliveryResults,
    csvPreview: csvContent.slice(0, 1200),
  };
}

export async function runDueScheduledReports(now = new Date()): Promise<ScheduledReportDeliveryResult[]> {
  const nowIso = now.toISOString();
  const dueReports = await SavedAnalyticsReport.find({
    "schedule.enabled": true,
    $or: [
      { "schedule.nextRunAt": null },
      { "schedule.nextRunAt": { $lte: nowIso } },
    ],
  });

  const results: ScheduledReportDeliveryResult[] = [];
  for (const report of dueReports) {
    if (!report.schedule?.recipients?.length) continue;
    const outcome = await runScheduledAnalyticsReport(report);
    results.push(outcome);
  }
  return results;
}

let scheduledReportsTimer: ReturnType<typeof setInterval> | null = null;

export function startScheduledReportsCron(): void {
  if (
    process.env.DISABLE_SCHEDULED_REPORTS_CRON === "true" ||
    process.env.NODE_ENV === "test" ||
    scheduledReportsTimer
  ) {
    return;
  }

  const intervalMs = Math.max(60_000, Number(process.env.ANALYTICS_REPORT_POLL_MS || 900_000));
  scheduledReportsTimer = setInterval(() => {
    runDueScheduledReports().catch((err) => {
      logger.error({ err }, "Scheduled analytics report cron sweep failed");
    });
  }, intervalMs);

  if (typeof scheduledReportsTimer.unref === "function") {
    scheduledReportsTimer.unref();
  }
  logger.info({ intervalMs }, "Scheduled analytics reports cron started");
}

export function stopScheduledReportsCron(): void {
  if (scheduledReportsTimer) {
    clearInterval(scheduledReportsTimer);
    scheduledReportsTimer = null;
  }
}
