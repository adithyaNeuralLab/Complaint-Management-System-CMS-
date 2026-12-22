import { getDbStatus } from "../../config/db";
import { Complaint, SavedAnalyticsReport } from "../../models";
import { getActiveSseClientCount } from "../../utils/notifications";
import { getOpsMetricsSnapshot } from "../opsAndBackupService";
import { computeEnterpriseDashboard } from "./aggregationService";

function escapeLabelValue(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n");
}

function metricLine(
  name: string,
  value: number,
  labels?: Record<string, string>
): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  if (!labels || Object.keys(labels).length === 0) {
    return `${name} ${safeVal}`;
  }
  const encoded = Object.entries(labels)
    .map(([k, v]) => `${k}="${escapeLabelValue(v)}"`)
    .join(",");
  return `${name}{${encoded}} ${safeVal}`;
}

export async function renderPrometheusMetrics(): Promise<string> {
  const dbStatus = getDbStatus();
  const ops = getOpsMetricsSnapshot(dbStatus);
  const mem = process.memoryUsage();
  const sseClients = getActiveSseClientCount();

  const lines: string[] = [
    "# HELP cms_process_uptime_seconds Node.js process uptime in seconds.",
    "# TYPE cms_process_uptime_seconds gauge",
    metricLine("cms_process_uptime_seconds", ops.uptimeSeconds),
    "# HELP cms_process_memory_rss_bytes Resident set size in bytes.",
    "# TYPE cms_process_memory_rss_bytes gauge",
    metricLine("cms_process_memory_rss_bytes", mem.rss),
    "# HELP cms_process_heap_used_bytes V8 heap used in bytes.",
    "# TYPE cms_process_heap_used_bytes gauge",
    metricLine("cms_process_heap_used_bytes", mem.heapUsed),
    "# HELP cms_db_connected MongoDB connection status (1=connected, 0=disconnected).",
    "# TYPE cms_db_connected gauge",
    metricLine("cms_db_connected", dbStatus.connected ? 1 : 0),
    "# HELP cms_sse_active_clients Active SSE client connections.",
    "# TYPE cms_sse_active_clients gauge",
    metricLine("cms_sse_active_clients", sseClients),
    "# HELP cms_http_requests_total Total HTTP requests handled by status class.",
    "# TYPE cms_http_requests_total counter",
    metricLine("cms_http_requests_total", ops.statusCounts["2xx"], { status_class: "2xx" }),
    metricLine("cms_http_requests_total", ops.statusCounts["3xx"], { status_class: "3xx" }),
    metricLine("cms_http_requests_total", ops.statusCounts["4xx"], { status_class: "4xx" }),
    metricLine("cms_http_requests_total", ops.statusCounts["5xx"], { status_class: "5xx" }),
    "# HELP cms_http_errors_total Total HTTP 5xx error responses.",
    "# TYPE cms_http_errors_total counter",
    metricLine("cms_http_errors_total", ops.errorRequests),
    "# HELP cms_http_request_duration_ms_avg Average HTTP request latency in milliseconds.",
    "# TYPE cms_http_request_duration_ms_avg gauge",
    metricLine("cms_http_request_duration_ms_avg", ops.avgLatencyMs),
  ];

  if (dbStatus.connected) {
    const [dashboard, savedReportCount, facetRows] = await Promise.all([
      computeEnterpriseDashboard({}),
      SavedAnalyticsReport.countDocuments(),
      Complaint.aggregate<{
        byStatus: Array<{ _id: string; count: number }>;
        byCategory: Array<{ _id: string; count: number }>;
        totals: Array<{
          emergencyCount: number;
          reopenedTickets: number;
          avgRating: number | null;
        }>;
      }>([
        { $match: { is_archived: { $ne: true } } },
        {
          $facet: {
            byStatus: [{ $group: { _id: { $ifNull: ["$status", "Pending"] }, count: { $sum: 1 } } }],
            byCategory: [{ $group: { _id: { $ifNull: ["$category", "Other"] }, count: { $sum: 1 } } }],
            totals: [
              {
                $group: {
                  _id: null,
                  emergencyCount: { $sum: { $cond: ["$is_emergency", 1, 0] } },
                  reopenedTickets: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$reopen_count", 0] }, 0] }, 1, 0] } },
                  avgRating: { $avg: "$rating" },
                },
              },
            ],
          },
        },
      ]),
    ]);

    const facet = facetRows[0];
    const totals = facet?.totals?.[0];
    const emergencyCount = totals?.emergencyCount ?? 0;
    const reopenedTickets = totals?.reopenedTickets ?? 0;
    const avgCsat =
      typeof totals?.avgRating === "number" ? Math.round(totals.avgRating * 100) / 100 : 0;
    const reopenRatePct = dashboard.kpis.total
      ? Math.round((reopenedTickets / dashboard.kpis.total) * 1000) / 10
      : 0;

    lines.push(
      "# HELP cms_complaints_total Total non-archived complaints.",
      "# TYPE cms_complaints_total gauge",
      metricLine("cms_complaints_total", dashboard.kpis.total),
      "# HELP cms_complaints_open Currently open (unresolved) complaints.",
      "# TYPE cms_complaints_open gauge",
      metricLine("cms_complaints_open", dashboard.kpis.open),
      "# HELP cms_complaints_overdue Overdue SLA-breached complaints.",
      "# TYPE cms_complaints_overdue gauge",
      metricLine("cms_complaints_overdue", dashboard.kpis.overdue),
      "# HELP cms_complaints_emergency Emergency SOS complaints.",
      "# TYPE cms_complaints_emergency gauge",
      metricLine("cms_complaints_emergency", emergencyCount),
      "# HELP cms_sla_compliance_percent Percentage of tickets within SLA.",
      "# TYPE cms_sla_compliance_percent gauge",
      metricLine("cms_sla_compliance_percent", dashboard.kpis.slaCompliancePct),
      "# HELP cms_mttr_hours Mean Time To Resolve in hours.",
      "# TYPE cms_mttr_hours gauge",
      metricLine("cms_mttr_hours", dashboard.kpis.mttrHours ?? 0),
      "# HELP cms_mtta_hours Mean Time To Acknowledge in hours.",
      "# TYPE cms_mtta_hours gauge",
      metricLine("cms_mtta_hours", dashboard.kpis.mttaHours ?? 0),
      "# HELP cms_csat_avg Average customer satisfaction rating (1-5).",
      "# TYPE cms_csat_avg gauge",
      metricLine("cms_csat_avg", avgCsat),
      "# HELP cms_reopen_rate_percent Percentage of tickets reopened.",
      "# TYPE cms_reopen_rate_percent gauge",
      metricLine("cms_reopen_rate_percent", reopenRatePct),
      "# HELP cms_saved_reports_total Total saved custom analytics reports.",
      "# TYPE cms_saved_reports_total gauge",
      metricLine("cms_saved_reports_total", savedReportCount)
    );

    const byStatus = facet?.byStatus || [];
    if (byStatus.length > 0) {
      lines.push(
        "# HELP cms_complaints_by_status Complaints grouped by lifecycle status.",
        "# TYPE cms_complaints_by_status gauge"
      );
      for (const item of byStatus) {
        lines.push(metricLine("cms_complaints_by_status", item.count, { status: String(item._id) }));
      }
    }

    const byCategory = facet?.byCategory || [];
    if (byCategory.length > 0) {
      lines.push(
        "# HELP cms_complaints_by_category Complaints grouped by category.",
        "# TYPE cms_complaints_by_category gauge"
      );
      for (const item of byCategory) {
        lines.push(metricLine("cms_complaints_by_category", item.count, { category: String(item._id) }));
      }
    }

    const depts = dashboard.cohorts.departmentVsDepartment || [];
    if (depts.length > 0) {
      lines.push(
        "# HELP cms_complaints_by_department Complaints grouped by department.",
        "# TYPE cms_complaints_by_department gauge"
      );
      for (const dept of depts) {
        lines.push(
          metricLine("cms_complaints_by_department", dept.total, { department: dept.department })
        );
      }
    }
  }

  return `${lines.join("\n")}\n`;
}
