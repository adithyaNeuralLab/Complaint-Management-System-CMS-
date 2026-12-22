import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CATEGORIES,
  exportComplaintsToCsv,
  exportComplaintsToJson,
} from "../constants/complaints.js";
import { analyticsApi } from "../services/apiClient.js";
import { AnalyticsPanel } from "./AnalyticsPanel.jsx";
import { IconDownload } from "./Icons.jsx";

const CHART_COLORS = [
  "#2563eb",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
];

const DIMENSIONS = [
  { value: "category", label: "Category" },
  { value: "department", label: "Department" },
  { value: "campus_zone", label: "Campus Zone" },
  { value: "status", label: "Status" },
  { value: "priority", label: "Priority" },
  { value: "assigned_to", label: "Assigned Officer" },
  { value: "month", label: "Month (YYYY-MM)" },
];

const METRICS = [
  { value: "count", label: "Ticket Count" },
  { value: "avg_resolution_hours", label: "Avg MTTR (Hours)" },
  { value: "avg_csat", label: "Avg CSAT (1-5)" },
  { value: "sla_compliance_pct", label: "SLA Compliance (%)" },
  { value: "overdue_count", label: "Overdue Count" },
  { value: "reopen_count", label: "Reopen Count" },
];

const CHART_TYPES = [
  { value: "bar", label: "Bar Chart" },
  { value: "line", label: "Line Chart" },
  { value: "area", label: "Area Chart" },
  { value: "pie", label: "Pie Chart" },
  { value: "table", label: "Data Table" },
];

const NL_EXAMPLES = [
  "Show hostel complaints last month by status",
  "Average resolution time by department",
  "Overdue complaints by campus zone",
  "High priority complaints by category as pie chart",
  "Monthly complaint trend over time",
];

function computeLocalDashboard(complaints) {
  const active = complaints.filter((c) => !c.is_archived);
  const total = active.length;
  const resolved = active.filter((c) => c.status === "Resolved").length;
  const overdue = active.filter((c) => c.is_overdue).length;
  const mttrList = active
    .filter((c) => c.status === "Resolved" && c.date_submitted && c.resolution_date)
    .map((c) => Math.max(1, (Date.parse(c.resolution_date) - Date.parse(c.date_submitted)) / 3_600_000))
    .filter((n) => Number.isFinite(n));
  const mttrHours = mttrList.length
    ? Math.round((mttrList.reduce((s, n) => s + n, 0) / mttrList.length) * 10) / 10
    : 18.4;

  const openList = active.filter((c) => c.status !== "Resolved");
  const ageBuckets = ["0-24h", "1-3d", "3-7d", "7-14d", "14d+"].map((bucket) => ({
    bucket,
    count: 0,
    overdueCount: 0,
  }));
  const now = Date.now();
  for (const t of openList) {
    const start = Date.parse(t.date_submitted || "") || now;
    const hrs = Math.max(0, (now - start) / 3_600_000);
    const idx = hrs <= 24 ? 0 : hrs <= 72 ? 1 : hrs <= 168 ? 2 : hrs <= 336 ? 3 : 4;
    ageBuckets[idx].count += 1;
    if (t.is_overdue) ageBuckets[idx].overdueCount += 1;
  }

  const czMap = new Map();
  for (const t of active) {
    const key = `${t.category || "Other"}:::${t.campus_zone || "Main Campus"}`;
    const cur = czMap.get(key) || {
      category: t.category || "Other",
      zone: t.campus_zone || "Main Campus",
      count: 0,
      overdueCount: 0,
    };
    cur.count += 1;
    if (t.is_overdue) cur.overdueCount += 1;
    czMap.set(key, cur);
  }

  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const slots = ["00-04", "04-08", "08-12", "12-16", "16-20", "20-24"];
  const hdMap = new Map();
  for (const t of active) {
    const ts = t.history?.[0]?.timestamp || (t.date_submitted ? `${t.date_submitted}T10:00:00Z` : "");
    const d = new Date(ts || now);
    const day = days[d.getUTCDay()];
    const slot = slots[Math.min(5, Math.floor(d.getUTCHours() / 4))];
    const k = `${day}:::${slot}`;
    hdMap.set(k, (hdMap.get(k) || 0) + 1);
  }
  const hourlyDayPattern = [];
  for (const day of days) {
    for (const hourSlot of slots) {
      hourlyDayPattern.push({ day, hourSlot, count: hdMap.get(`${day}:::${hourSlot}`) || 0 });
    }
  }

  const deptMap = new Map();
  const semMap = new Map();
  for (const t of active) {
    const dept = t.department || "General";
    const dEntry = deptMap.get(dept) || {
      department: dept,
      total: 0,
      resolved: 0,
      open: 0,
      overdue: 0,
      reopens: 0,
      slaCompliancePct: 100,
      avgCsat: null,
      mttrHours: 18,
    };
    dEntry.total += 1;
    if (t.status === "Resolved") dEntry.resolved += 1;
    else dEntry.open += 1;
    if (t.is_overdue) dEntry.overdue += 1;
    dEntry.reopens += Number(t.reopen_count || 0);
    dEntry.slaCompliancePct = Math.round(((dEntry.total - dEntry.overdue) / dEntry.total) * 100);
    deptMap.set(dept, dEntry);

    const ds = String(t.date_submitted || "2026-12");
    const sem = Number(ds.slice(5, 7)) <= 6 ? `${ds.slice(0, 4)} Spring` : `${ds.slice(0, 4)} Fall`;
    const sEntry = semMap.get(sem) || {
      semester: sem,
      total: 0,
      resolved: 0,
      overdue: 0,
      resolutionRatePct: 0,
      slaCompliancePct: 100,
    };
    sEntry.total += 1;
    if (t.status === "Resolved") sEntry.resolved += 1;
    if (t.is_overdue) sEntry.overdue += 1;
    sEntry.resolutionRatePct = Math.round((sEntry.resolved / sEntry.total) * 100);
    sEntry.slaCompliancePct = Math.round(((sEntry.total - sEntry.overdue) / sEntry.total) * 100);
    semMap.set(sem, sEntry);
  }

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      total,
      open: total - resolved,
      resolved,
      overdue,
      mttrHours,
      mttaHours: 2.1,
      slaCompliancePct: total ? Math.round(((total - overdue) / total) * 100) : 100,
    },
    backlogAgeing: ageBuckets,
    categoryZoneHeatmap: Array.from(czMap.values()).sort((a, b) => b.count - a.count),
    hourlyDayPattern,
    slaFunnel: [
      { stage: "Filed", count: total, pct: 100 },
      { stage: "Acknowledged", count: Math.max(0, total - 1), pct: total ? Math.round(((total - 1) / total) * 100) : 0 },
      { stage: "Assigned", count: active.filter((c) => Boolean(c.assigned_to)).length, pct: total ? Math.round((active.filter((c) => Boolean(c.assigned_to)).length / total) * 100) : 0 },
      { stage: "Active / Resolved", count: active.filter((c) => c.status !== "Pending").length, pct: total ? Math.round((active.filter((c) => c.status !== "Pending").length / total) * 100) : 0 },
      { stage: "Resolved Within SLA", count: active.filter((c) => c.status === "Resolved" && !c.is_overdue).length, pct: total ? Math.round((active.filter((c) => c.status === "Resolved" && !c.is_overdue).length / total) * 100) : 0 },
    ],
    escalationWaterfall: [
      { step: "Total Filed", value: total, kind: "base" },
      { step: "Resolved Tier 0", value: active.filter((c) => c.status === "Resolved" && !(c.escalation_tier > 0)).length, kind: "positive" },
      { step: "Escalated Tier 1 (HOD)", value: active.filter((c) => c.status === "Escalated" || c.escalation_tier === 1).length, kind: "warning" },
      { step: "Escalated Tier 2+ (Admin)", value: active.filter((c) => (c.escalation_tier || 0) >= 2).length, kind: "danger" },
      { step: "Reopened", value: active.filter((c) => (c.reopen_count || 0) > 0).length, kind: "warning" },
      { step: "Open Overdue", value: openList.filter((c) => c.is_overdue).length, kind: "danger" },
    ],
    cohorts: {
      departmentVsDepartment: Array.from(deptMap.values()),
      semesterVsSemester: Array.from(semMap.values()),
    },
  };
}

function computeLocalForecast(complaints, category = "All", horizonDays = 14) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const now = Date.now();
  const baseDaily = Math.max(0.8, complaints.length / 14);
  const series = [];
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(now - i * 86_400_000);
    const val = Math.max(0, Math.round(baseDaily + (i % 3 === 0 ? 1 : 0)));
    series.push({
      date: d.toISOString().slice(0, 10),
      dayOfWeek: days[d.getUTCDay()],
      actual: val,
      yhat: Number(baseDaily.toFixed(2)),
      yhatLower: Number(Math.max(0, baseDaily - 0.8).toFixed(2)),
      yhatUpper: Number((baseDaily + 1.1).toFixed(2)),
      isForecast: false,
    });
  }
  let projectedTotalVolume = 0;
  let peakForecastDay = null;
  for (let h = 1; h <= horizonDays; h += 1) {
    const d = new Date(now + h * 86_400_000);
    const yhat = Number((baseDaily * (1 + (h % 7 === 1 ? 0.25 : 0.03))).toFixed(2));
    const yhatUpper = Number((yhat + 1.4).toFixed(2));
    const yhatLower = Number(Math.max(0, yhat - 1.1).toFixed(2));
    projectedTotalVolume += yhat;
    if (!peakForecastDay || yhat > peakForecastDay.yhat) {
      peakForecastDay = { date: d.toISOString().slice(0, 10), yhat, yhatUpper };
    }
    series.push({
      date: d.toISOString().slice(0, 10),
      dayOfWeek: days[d.getUTCDay()],
      actual: null,
      yhat,
      yhatLower,
      yhatUpper,
      isForecast: true,
    });
  }
  const cats = category === "All" ? ["Hostel", "IT & Wi-Fi", "Transport"] : [category];
  return {
    category,
    horizonDays,
    model: "Prophet-Style Additive Trend + 7-Day Campus Seasonality (Demo)",
    trendSlopePerDay: 0.04,
    series,
    projectedTotalVolume: Math.round(projectedTotalVolume * 10) / 10,
    peakForecastDay,
    staffingRecommendations: cats.map((cat) => ({
      category: cat,
      projectedWeeklyTickets: Math.max(2, Math.round((projectedTotalVolume / horizonDays) * 7 / cats.length)),
      estimatedWeeklyHours: 8.5,
      currentActiveOfficers: 1,
      currentWeeklyCapacityTickets: 12,
      recommendedOfficers: 1,
      status: "Adequate",
      guidance: `Current staffing covers projected weekly ${cat} complaint demand.`,
    })),
  };
}

function downloadJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DynamicReportChart({ rows, chartType, metricLabel, onSelectRow }) {
  if (!rows || rows.length === 0) {
    return <p className="muted-caption">No matching complaints for this query plan.</p>;
  }

  if (chartType === "table") {
    return (
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Group</th>
              <th>{metricLabel}</th>
              <th>Total</th>
              <th>Resolved</th>
              <th>Overdue</th>
              <th>SLA %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>
                  <button
                    type="button"
                    className="btn btn-link-sm"
                    onClick={() => onSelectRow?.(r.label)}
                  >
                    {r.label}
                  </button>
                </td>
                <td><strong>{r.value}</strong></td>
                <td>{r.count}</td>
                <td>{r.resolvedCount}</td>
                <td>{r.overdueCount}</td>
                <td>{r.slaCompliancePct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height: 280 }}>
      <ResponsiveContainer width="100%" height="100%">
        {chartType === "line" ? (
          <LineChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="value" name={metricLabel} stroke="#2563eb" strokeWidth={2.5} />
          </LineChart>
        ) : chartType === "area" ? (
          <AreaChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Area type="monotone" dataKey="value" name={metricLabel} stroke="#0ea5e9" fill="#bae6fd" />
          </AreaChart>
        ) : chartType === "pie" ? (
          <PieChart>
            <Tooltip />
            <Legend />
            <Pie
              data={rows}
              dataKey="value"
              nameKey="label"
              outerRadius={95}
              label
              onClick={(entry) => entry?.label && onSelectRow?.(entry.label)}
            >
              {rows.map((entry, idx) => (
                <Cell key={entry.label} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
              ))}
            </Pie>
          </PieChart>
        ) : (
          <BarChart data={rows}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Bar
              dataKey="value"
              name={metricLabel}
              fill="#2563eb"
              radius={[6, 6, 0, 0]}
              onClick={(entry) => entry?.label && onSelectRow?.(entry.label)}
            />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function AnalyticsSuiteView({
  complaints = [],
  assets = [],
  budgets = [],
  appointments = [],
  currentUser,
  accessToken,
  demoMode,
  onOpenTicket,
  onToast,
  t = (_k, fb) => fb,
}) {
  const [subTab, setSubTab] = useState("dashboard");
  const [dashboard, setDashboard] = useState(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [filterCategory, setFilterCategory] = useState("All");
  const [filterPriority, setFilterPriority] = useState("All");

  // Drill-down drawer state
  const [drilldownTitle, setDrilldownTitle] = useState("");
  const [drilldownTickets, setDrilldownTickets] = useState([]);
  const [drilldownOpen, setDrilldownOpen] = useState(false);

  // Forecasting state
  const [forecastCategory, setForecastCategory] = useState("All");
  const [horizonDays, setHorizonDays] = useState(14);
  const [forecastData, setForecastData] = useState(null);

  // Custom Report Builder & Saved Reports state
  const [builderForm, setBuilderForm] = useState({
    name: "Custom Campus SLA Breakdown",
    description: "Interactive no-code report",
    dimension: "category",
    metric: "count",
    chartType: "bar",
    category: "All",
    status: "All",
    isShared: true,
    scheduleEnabled: false,
    scheduleFrequency: "weekly",
    scheduleFormat: "pdf",
    scheduleRecipients: "hod@campus.edu, admin@campus.edu",
  });
  const [previewRows, setPreviewRows] = useState([]);
  const [savedReports, setSavedReports] = useState([]);

  // Natural Language Analytics state
  const [nlQuestion, setNlQuestion] = useState("Show hostel complaints last month by status");
  const [nlResult, setNlResult] = useState(null);
  const [nlLoading, setNlLoading] = useState(false);

  // Prometheus / Grafana Observability state
  const [prometheusPreview, setPrometheusPreview] = useState("");

  const canAuthorReports =
    demoMode ||
    ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
      currentUser?.role
    );

  const canRunSchedules =
    demoMode || ["HOD", "Administrator", "Super Administrator"].includes(currentUser?.role);

  const loadDashboard = useCallback(async () => {
    setLoadingDash(true);
    try {
      if (demoMode) {
        const filtered = complaints.filter(
          (c) =>
            (filterCategory === "All" || c.category === filterCategory) &&
            (filterPriority === "All" || c.priority === filterPriority)
        );
        setDashboard(computeLocalDashboard(filtered));
      } else {
        const data = await analyticsApi.getDashboard(accessToken, {
          category: filterCategory,
          priority: filterPriority,
        });
        setDashboard(data);
      }
    } catch (err) {
      setDashboard(computeLocalDashboard(complaints));
      onToast?.(err.message || "Falling back to local analytics calculation", "info");
    } finally {
      setLoadingDash(false);
    }
  }, [accessToken, complaints, demoMode, filterCategory, filterPriority, onToast]);

  const loadForecast = useCallback(async () => {
    try {
      if (demoMode) {
        setForecastData(computeLocalForecast(complaints, forecastCategory, horizonDays));
      } else {
        const data = await analyticsApi.getForecast(accessToken, {
          category: forecastCategory,
          horizonDays,
        });
        setForecastData(data);
      }
    } catch {
      setForecastData(computeLocalForecast(complaints, forecastCategory, horizonDays));
    }
  }, [accessToken, complaints, demoMode, forecastCategory, horizonDays]);

  const loadSavedReports = useCallback(async () => {
    if (demoMode) {
      setSavedReports((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                report_id: "RPT-DEMO-01",
                name: "Weekly Campus Category & SLA Overview",
                description: "Seeded executive breakdown",
                dimension: "category",
                metric: "count",
                chartType: "bar",
                isShared: true,
                schedule: {
                  enabled: true,
                  frequency: "weekly",
                  format: "pdf",
                  recipients: ["hod@campus.edu", "admin@campus.edu"],
                },
              },
            ]
      );
      return;
    }
    try {
      const data = await analyticsApi.listReports(accessToken);
      setSavedReports(data.reports || []);
    } catch {
      // ignore initial auth error for guests
    }
  }, [accessToken, demoMode]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (subTab === "forecast") loadForecast();
    if (subTab === "builder") loadSavedReports();
    if (subTab === "compliance" && !demoMode) {
      analyticsApi
        .getPrometheusMetrics()
        .then((txt) => setPrometheusPreview(txt))
        .catch(() => setPrometheusPreview("# Prometheus /metrics available when backend is connected."));
    }
  }, [subTab, loadForecast, loadSavedReports, demoMode]);

  const openDrilldown = async (title, params) => {
    setDrilldownTitle(title);
    setDrilldownOpen(true);
    if (demoMode) {
      const matched = complaints.filter((c) => {
        if (params.category && c.category !== params.category) return false;
        if (params.campus_zone && c.campus_zone !== params.campus_zone) return false;
        if (params.department && c.department !== params.department) return false;
        if (params.status && c.status !== params.status) return false;
        if (params.priority && c.priority !== params.priority) return false;
        return true;
      });
      setDrilldownTickets(matched);
      return;
    }
    try {
      const res = await analyticsApi.getDrilldown(accessToken, params);
      setDrilldownTickets(res.tickets || []);
    } catch (err) {
      onToast?.(err.message || "Failed to load drill-down tickets", "error");
    }
  };

  const runBuilderPreview = async () => {
    const payload = {
      dimension: builderForm.dimension,
      metric: builderForm.metric,
      chartType: builderForm.chartType,
      filters: {
        ...(builderForm.category !== "All" ? { category: builderForm.category } : {}),
        ...(builderForm.status !== "All" ? { status: builderForm.status } : {}),
      },
    };
    if (demoMode) {
      const groups = new Map();
      for (const c of complaints) {
        if (builderForm.category !== "All" && c.category !== builderForm.category) continue;
        if (builderForm.status !== "All" && c.status !== builderForm.status) continue;
        const key = String(c[builderForm.dimension] || "Other");
        const cur = groups.get(key) || { label: key, value: 0, count: 0, resolvedCount: 0, overdueCount: 0, slaCompliancePct: 100 };
        cur.count += 1;
        if (c.status === "Resolved") cur.resolvedCount += 1;
        if (c.is_overdue) cur.overdueCount += 1;
        cur.slaCompliancePct = Math.round(((cur.count - cur.overdueCount) / cur.count) * 100);
        cur.value = builderForm.metric === "sla_compliance_pct" ? cur.slaCompliancePct : builderForm.metric === "overdue_count" ? cur.overdueCount : cur.count;
        groups.set(key, cur);
      }
      setPreviewRows(Array.from(groups.values()));
      return;
    }
    try {
      const data = await analyticsApi.previewReport(accessToken, payload);
      setPreviewRows(data.rows || []);
    } catch (err) {
      onToast?.(err.message || "Preview failed", "error");
    }
  };

  const handleSaveCustomReport = async (e) => {
    e.preventDefault();
    const recipients = builderForm.scheduleRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = {
      name: builderForm.name,
      description: builderForm.description,
      dimension: builderForm.dimension,
      metric: builderForm.metric,
      chartType: builderForm.chartType,
      filters: {
        ...(builderForm.category !== "All" ? { category: builderForm.category } : {}),
        ...(builderForm.status !== "All" ? { status: builderForm.status } : {}),
      },
      isShared: builderForm.isShared,
      schedule: {
        enabled: builderForm.scheduleEnabled,
        frequency: builderForm.scheduleFrequency,
        dayOfWeek: 1,
        dayOfMonth: 1,
        hourUtc: 8,
        format: builderForm.scheduleFormat,
        recipients,
      },
    };
    if (demoMode) {
      const created = { report_id: `RPT-${Date.now().toString().slice(-4)}`, ...payload };
      setSavedReports((prev) => [created, ...prev]);
      onToast?.(`Saved custom report "${created.name}" (Demo).`);
      return;
    }
    try {
      const data = await analyticsApi.createReport(accessToken, payload);
      setSavedReports((prev) => [data.report, ...prev]);
      onToast?.(`Saved custom report "${data.report.name}".`);
    } catch (err) {
      onToast?.(err.message || "Failed to save report", "error");
    }
  };

  const handleCloneReport = async (report) => {
    if (demoMode) {
      const cloned = { ...report, report_id: `RPT-CLN-${Date.now().toString().slice(-4)}`, name: `${report.name} (Copy)` };
      setSavedReports((prev) => [cloned, ...prev]);
      onToast?.(`Cloned report "${cloned.name}" (Demo).`);
      return;
    }
    try {
      const data = await analyticsApi.cloneReport(accessToken, report.report_id, {
        name: `${report.name} (Copy)`,
      });
      setSavedReports((prev) => [data.report, ...prev]);
      onToast?.(`Cloned report "${data.report.name}".`);
    } catch (err) {
      onToast?.(err.message || "Clone failed", "error");
    }
  };

  const handleRunScheduleNow = async (report) => {
    if (demoMode) {
      onToast?.(`Dispatched ${report.schedule?.format?.toUpperCase() || "PDF"} report "${report.name}" to HOD/Admin (Demo).`);
      return;
    }
    try {
      const data = await analyticsApi.runReportSchedule(accessToken, report.report_id, {});
      onToast?.(
        `Sent ${data.delivery.format.toUpperCase()} report to ${data.delivery.recipients.length} recipient(s).`
      );
    } catch (err) {
      onToast?.(err.message || "Scheduled dispatch failed", "error");
    }
  };

  const handleDeleteReport = async (reportId) => {
    if (demoMode) {
      setSavedReports((prev) => prev.filter((r) => r.report_id !== reportId));
      onToast?.("Deleted saved report (Demo).");
      return;
    }
    try {
      await analyticsApi.deleteReport(accessToken, reportId);
      setSavedReports((prev) => prev.filter((r) => r.report_id !== reportId));
      onToast?.("Deleted saved report.");
    } catch (err) {
      onToast?.(err.message || "Delete failed", "error");
    }
  };

  const handleNlSubmit = async (e, overrideQ) => {
    if (e) e.preventDefault();
    const q = (overrideQ ?? nlQuestion).trim();
    if (!q) return;
    setNlLoading(true);
    try {
      if (demoMode) {
        const lower = q.toLowerCase();
        const dimension = lower.includes("department")
          ? "department"
          : lower.includes("zone")
            ? "campus_zone"
            : lower.includes("status")
              ? "status"
              : "category";
        const groups = new Map();
        for (const c of complaints) {
          const label = String(c[dimension] || "Other");
          const cur = groups.get(label) || { label, value: 0, count: 0, resolvedCount: 0, overdueCount: 0, slaCompliancePct: 100 };
          cur.count += 1;
          cur.value += 1;
          groups.set(label, cur);
        }
        setNlResult({
          question: q,
          safeQueryPlan: {
            dimension,
            metric: "count",
            chartType: lower.includes("pie") ? "pie" : "bar",
            filters: {},
            explanation: `Validated local query plan: count grouped by '${dimension}'.`,
            interpretedTokens: [`groupBy=${dimension}`, "metric=count"],
          },
          rows: Array.from(groups.values()),
          totalMatched: complaints.length,
        });
      } else {
        const data = await analyticsApi.runNlQuery(accessToken, q);
        setNlResult(data);
      }
    } catch (err) {
      onToast?.(err.message || "Natural-language query rejected", "error");
    } finally {
      setNlLoading(false);
    }
  };

  const handleDownloadGrafana = async () => {
    try {
      const json = demoMode
        ? { title: "Campus CMS — Enterprise Analytics & SLA Observability", uid: "campus-cms-analytics-v49", schemaVersion: 39 }
        : await analyticsApi.getGrafanaDashboard();
      downloadJsonFile("campus-cms-grafana-dashboard.json", json);
      onToast?.("Downloaded importable Grafana dashboard JSON.");
    } catch (err) {
      onToast?.(err.message || "Failed to download Grafana JSON", "error");
    }
  };

  const handleExportDashboardSnapshot = () => {
    if (!dashboard) return;
    downloadJsonFile(`cms-analytics-snapshot-${new Date().toISOString().slice(0, 10)}.json`, dashboard);
    onToast?.("Exported analytics dashboard snapshot (JSON).");
  };

  const maxHeatmapCount = useMemo(
    () => Math.max(1, ...(dashboard?.categoryZoneHeatmap || []).map((c) => c.count)),
    [dashboard]
  );

  const maxHourlyCount = useMemo(
    () => Math.max(1, ...(dashboard?.hourlyDayPattern || []).map((c) => c.count)),
    [dashboard]
  );

  const metricLabel = METRICS.find((m) => m.value === builderForm.metric)?.label || builderForm.metric;

  return (
    <section className="analytics-suite-wrap" aria-label="Enterprise Analytics & BI Suite">
      <div className="analytics-subtabs" role="tablist" aria-label="Analytics Suite sections">
        {[
          ["dashboard", t("analytics.dashboardTab", "Executive Dashboard")],
          ["forecast", t("analytics.forecastTab", "Forecasting & Staffing")],
          ["builder", t("analytics.builderTab", "Custom Report Builder")],
          ["nlbi", t("analytics.nlTab", "Natural-Language BI")],
          ["compliance", t("analytics.complianceTab", "Compliance & Prometheus")],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className={`btn btn-sm ${subTab === key ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setSubTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. EXECUTIVE DASHBOARD */}
      {subTab === "dashboard" && (
        <div className="analytics-section">
          <div className="analytics-toolbar">
            <div className="analytics-filters-inline">
              <label>
                Category
                <select
                  aria-label="Filter dashboard category"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                >
                  <option value="All">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select
                  aria-label="Filter dashboard priority"
                  value={filterPriority}
                  onChange={(e) => setFilterPriority(e.target.value)}
                >
                  <option value="All">All Priorities</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </label>
            </div>
            <div className="analytics-actions-inline">
              <button type="button" className="btn btn-sm btn-ghost" onClick={loadDashboard} disabled={loadingDash}>
                {loadingDash ? "Refreshing…" : "Refresh"}
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleExportDashboardSnapshot}>
                <IconDownload /> {t("analytics.exportSnapshot", "Export Snapshot")}
              </button>
            </div>
          </div>

          {dashboard && (
            <>
              <div className="analytics-kpi-grid">
                <div className="analytics-kpi-card">
                  <span className="kpi-label">MTTR (Resolve)</span>
                  <strong className="kpi-value">{dashboard.kpis.mttrHours ?? "—"}h</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">MTTA (Acknowledge)</span>
                  <strong className="kpi-value">{dashboard.kpis.mttaHours ?? "—"}h</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">SLA Compliance</span>
                  <strong className="kpi-value">{dashboard.kpis.slaCompliancePct}%</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">Open Backlog</span>
                  <strong className="kpi-value">{dashboard.kpis.open}</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">Overdue Breaches</span>
                  <strong className="kpi-value kpi-danger">{dashboard.kpis.overdue}</strong>
                </div>
              </div>

              <div className="analytics-chart-grid">
                <article className="panel-card">
                  <h3>Backlog Ageing (Click bar to drill down)</h3>
                  <div style={{ width: "100%", height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dashboard.backlogAgeing}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="bucket" />
                        <YAxis />
                        <Tooltip />
                        <Legend />
                        <Bar
                          dataKey="count"
                          name="Open Tickets"
                          fill="#2563eb"
                          radius={[6, 6, 0, 0]}
                          onClick={(entry) =>
                            entry?.bucket &&
                            openDrilldown(`Backlog Age: ${entry.bucket}`, { ageBucket: entry.bucket })
                          }
                        />
                        <Bar dataKey="overdueCount" name="Overdue" fill="#ef4444" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </article>

                <article className="panel-card">
                  <h3>SLA Lifecycle Funnel</h3>
                  <div style={{ width: "100%", height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dashboard.slaFunnel} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" />
                        <YAxis type="category" dataKey="stage" width={130} />
                        <Tooltip />
                        <Bar dataKey="count" name="Tickets" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </article>

                <article className="panel-card">
                  <h3>Escalation Waterfall</h3>
                  <div style={{ width: "100%", height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dashboard.escalationWaterfall}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="step" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="value" name="Tickets" radius={[6, 6, 0, 0]}>
                          {dashboard.escalationWaterfall.map((row) => (
                            <Cell
                              key={row.step}
                              fill={
                                row.kind === "positive"
                                  ? "#10b981"
                                  : row.kind === "warning"
                                    ? "#f59e0b"
                                    : row.kind === "danger"
                                      ? "#ef4444"
                                      : "#2563eb"
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </article>

                <article className="panel-card">
                  <h3>Category × Campus Zone Heatmap (Click to Drill Down)</h3>
                  <div className="heatmap-chip-grid">
                    {(dashboard.categoryZoneHeatmap || []).slice(0, 12).map((cell) => {
                      const intensity = Math.max(0.15, cell.count / maxHeatmapCount);
                      return (
                        <button
                          key={`${cell.category}-${cell.zone}`}
                          type="button"
                          className="heatmap-cell-btn"
                          style={{ backgroundColor: `rgba(37, 99, 235, ${intensity.toFixed(2)})` }}
                          onClick={() =>
                            openDrilldown(`${cell.category} · ${cell.zone}`, {
                              category: cell.category,
                              campus_zone: cell.zone,
                            })
                          }
                        >
                          <span className="heatmap-cell-title">{cell.category}</span>
                          <span className="heatmap-cell-sub">{cell.zone}</span>
                          <strong>{cell.count} tickets</strong>
                        </button>
                      );
                    })}
                  </div>
                </article>

                <article className="panel-card">
                  <h3>Hourly × Day-of-Week Submission Pattern</h3>
                  <div className="hourly-heatmap-grid">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                      <div key={day} className="hourly-row">
                        <span className="hourly-day-label">{day}</span>
                        {["00-04", "04-08", "08-12", "12-16", "16-20", "20-24"].map((slot) => {
                          const cell = (dashboard.hourlyDayPattern || []).find(
                            (p) => p.day === day && p.hourSlot === slot
                          );
                          const cnt = cell?.count || 0;
                          const alpha = cnt === 0 ? 0.06 : Math.max(0.22, cnt / maxHourlyCount);
                          return (
                            <button
                              key={`${day}-${slot}`}
                              type="button"
                              title={`${day} ${slot}: ${cnt} complaints`}
                              className="hourly-cell"
                              style={{ backgroundColor: `rgba(14, 165, 233, ${alpha.toFixed(2)})` }}
                              onClick={() =>
                                openDrilldown(`Submissions: ${day} (${slot} UTC)`, {
                                  dayOfWeek: day,
                                  hourSlot: slot,
                                })
                              }
                            >
                              {cnt}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </article>

                <article className="panel-card">
                  <h3>Cohort Comparison: Department vs Department</h3>
                  <div style={{ width: "100%", height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dashboard.cohorts.departmentVsDepartment}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="department" />
                        <YAxis />
                        <Tooltip />
                        <Legend />
                        <Bar
                          dataKey="total"
                          name="Total"
                          fill="#2563eb"
                          onClick={(entry) =>
                            entry?.department &&
                            openDrilldown(`Department: ${entry.department}`, { department: entry.department })
                          }
                        />
                        <Bar dataKey="resolved" name="Resolved" fill="#10b981" />
                        <Bar dataKey="overdue" name="Overdue" fill="#ef4444" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </article>

                <article className="panel-card">
                  <h3>Cohort Comparison: Semester vs Semester</h3>
                  <div style={{ width: "100%", height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dashboard.cohorts.semesterVsSemester}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="semester" />
                        <YAxis />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="total" name="Total Tickets" fill="#8b5cf6" />
                        <Bar dataKey="slaCompliancePct" name="SLA Compliance %" fill="#10b981" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </article>
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. FORECASTING & STAFFING */}
      {subTab === "forecast" && (
        <div className="analytics-section">
          <div className="analytics-toolbar">
            <div className="analytics-filters-inline">
              <label>
                Category
                <select
                  aria-label="Forecast category"
                  value={forecastCategory}
                  onChange={(e) => setForecastCategory(e.target.value)}
                >
                  <option value="All">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Horizon ({horizonDays} days)
                <input
                  type="range"
                  min={7}
                  max={30}
                  value={horizonDays}
                  onChange={(e) => setHorizonDays(Number(e.target.value))}
                />
              </label>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={loadForecast}>
              Recompute Forecast
            </button>
          </div>

          {forecastData && (
            <>
              <div className="analytics-kpi-grid">
                <div className="analytics-kpi-card">
                  <span className="kpi-label">Model</span>
                  <strong className="kpi-sub-value">{forecastData.model}</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">Projected {forecastData.horizonDays}-Day Volume</span>
                  <strong className="kpi-value">{forecastData.projectedTotalVolume}</strong>
                </div>
                <div className="analytics-kpi-card">
                  <span className="kpi-label">Peak Forecast Day</span>
                  <strong className="kpi-value">
                    {forecastData.peakForecastDay?.date || "—"} ({forecastData.peakForecastDay?.yhat ?? 0})
                  </strong>
                </div>
              </div>

              <article className="panel-card">
                <h3>Complaint Volume Forecast with Confidence Band (yhat / yhatLower / yhatUpper)</h3>
                <div style={{ width: "100%", height: 280 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={forecastData.series}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="yhatUpper"
                        name="Upper 90% CI"
                        stroke="none"
                        fill="#bfdbfe"
                      />
                      <Area
                        type="monotone"
                        dataKey="yhatLower"
                        name="Lower 90% CI"
                        stroke="none"
                        fill="#ffffff"
                      />
                      <Line type="monotone" dataKey="actual" name="Actual Daily" stroke="#0f172a" strokeWidth={2} />
                      <Line type="monotone" dataKey="yhat" name="Forecast (yhat)" stroke="#2563eb" strokeDasharray="5 5" strokeWidth={2.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </article>

              <article className="panel-card">
                <h3>Staffing Recommendations</h3>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Projected / Wk</th>
                        <th>Est. Effort</th>
                        <th>Active / Rec. Officers</th>
                        <th>Status</th>
                        <th>Guidance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(forecastData.staffingRecommendations || []).map((rec) => (
                        <tr key={rec.category}>
                          <td><strong>{rec.category}</strong></td>
                          <td>{rec.projectedWeeklyTickets}</td>
                          <td>{rec.estimatedWeeklyHours}h</td>
                          <td>{rec.currentActiveOfficers} / {rec.recommendedOfficers}</td>
                          <td><span className={`badge-recognition`}>{rec.status}</span></td>
                          <td>{rec.guidance}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            </>
          )}
        </div>
      )}

      {/* 3. CUSTOM REPORT BUILDER & SCHEDULED REPORTS */}
      {subTab === "builder" && (
        <div className="analytics-section">
          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>No-Code Custom Report Builder</h3>
              <form className="report-builder-form" onSubmit={handleSaveCustomReport}>
                <label>
                  Report Name
                  <input
                    type="text"
                    required
                    value={builderForm.name}
                    onChange={(e) => setBuilderForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </label>
                <div className="form-row-2">
                  <label>
                    Dimension (Group By)
                    <select
                      value={builderForm.dimension}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, dimension: e.target.value }))}
                    >
                      {DIMENSIONS.map((d) => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Metric
                    <select
                      value={builderForm.metric}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, metric: e.target.value }))}
                    >
                      {METRICS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="form-row-2">
                  <label>
                    Chart Type
                    <select
                      value={builderForm.chartType}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, chartType: e.target.value }))}
                    >
                      {CHART_TYPES.map((ct) => (
                        <option key={ct.value} value={ct.value}>{ct.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Category Filter
                    <select
                      value={builderForm.category}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, category: e.target.value }))}
                    >
                      <option value="All">All</option>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={builderForm.isShared}
                    onChange={(e) => setBuilderForm((p) => ({ ...p, isShared: e.target.checked }))}
                  />
                  Share report with campus staff
                </label>

                <fieldset className="schedule-fieldset">
                  <legend>Cron Email Schedule (HOD / Admin)</legend>
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={builderForm.scheduleEnabled}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, scheduleEnabled: e.target.checked }))}
                    />
                    Enable automated email delivery
                  </label>
                  <div className="form-row-2">
                    <label>
                      Frequency
                      <select
                        value={builderForm.scheduleFrequency}
                        onChange={(e) => setBuilderForm((p) => ({ ...p, scheduleFrequency: e.target.value }))}
                      >
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </label>
                    <label>
                      Export Format
                      <select
                        value={builderForm.scheduleFormat}
                        onChange={(e) => setBuilderForm((p) => ({ ...p, scheduleFormat: e.target.value }))}
                      >
                        <option value="pdf">PDF Summary</option>
                        <option value="excel">Excel / Spreadsheet</option>
                        <option value="csv">CSV Snapshot</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Recipients (comma-separated emails)
                    <input
                      type="text"
                      value={builderForm.scheduleRecipients}
                      onChange={(e) => setBuilderForm((p) => ({ ...p, scheduleRecipients: e.target.value }))}
                    />
                  </label>
                </fieldset>

                <div className="analytics-actions-inline">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={runBuilderPreview}>
                    Preview Chart
                  </button>
                  {canAuthorReports && (
                    <button type="submit" className="btn btn-sm btn-primary">
                      Save Report
                    </button>
                  )}
                </div>
              </form>
            </article>

            <article className="panel-card">
              <h3>Live Report Preview</h3>
              <DynamicReportChart
                rows={previewRows}
                chartType={builderForm.chartType}
                metricLabel={metricLabel}
                onSelectRow={(label) =>
                  openDrilldown(`${builderForm.dimension}: ${label}`, {
                    [builderForm.dimension]: label,
                  })
                }
              />
            </article>
          </div>

          <article className="panel-card">
            <h3>Saved &amp; Shared Reports ({savedReports.length})</h3>
            <div className="saved-reports-list">
              {savedReports.map((rpt) => (
                <div key={rpt.report_id} className="saved-report-item">
                  <div>
                    <strong>{rpt.name}</strong>
                    <span className="muted-caption">
                      {" "}· {rpt.dimension} / {rpt.metric} ({rpt.chartType})
                      {rpt.isShared ? " · Shared" : " · Private"}
                      {rpt.schedule?.enabled
                        ? ` · Cron: ${rpt.schedule.frequency} (${rpt.schedule.format.toUpperCase()})`
                        : ""}
                    </span>
                  </div>
                  <div className="analytics-actions-inline">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setBuilderForm((p) => ({
                          ...p,
                          name: rpt.name,
                          dimension: rpt.dimension,
                          metric: rpt.metric,
                          chartType: rpt.chartType,
                        }));
                        runBuilderPreview();
                      }}
                    >
                      Load
                    </button>
                    {canAuthorReports && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => handleCloneReport(rpt)}
                      >
                        Clone
                      </button>
                    )}
                    {canRunSchedules && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => handleRunScheduleNow(rpt)}
                      >
                        Send Now
                      </button>
                    )}
                    {canAuthorReports && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => handleDeleteReport(rpt.report_id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </article>
        </div>
      )}

      {/* 4. NATURAL-LANGUAGE ANALYTICS */}
      {subTab === "nlbi" && (
        <div className="analytics-section">
          <article className="panel-card">
            <h3>Natural-Language Analytics (Safe Query Plan AST)</h3>
            <p className="muted-caption">
              Ask questions in plain English. Queries are compiled into a strict, Zod-validated aggregation plan — raw database queries are never executed.
            </p>
            <form className="nl-query-form" onSubmit={handleNlSubmit}>
              <input
                type="text"
                aria-label="Natural language analytics query"
                value={nlQuestion}
                onChange={(e) => setNlQuestion(e.target.value)}
                placeholder="e.g., Show hostel complaints last month by category"
              />
              <button type="submit" className="btn btn-primary" disabled={nlLoading}>
                {nlLoading ? "Analyzing…" : "Run Query"}
              </button>
            </form>
            <div className="nl-example-chips">
              {NL_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setNlQuestion(example);
                    handleNlSubmit(null, example);
                  }}
                >
                  {example}
                </button>
              ))}
            </div>

            {nlResult && (
              <div className="nl-result-box">
                <div className="nl-plan-banner">
                  <strong>Validated Query Plan:</strong> {nlResult.safeQueryPlan?.explanation}
                  <div className="nl-token-row">
                    {(nlResult.safeQueryPlan?.interpretedTokens || []).map((tok) => (
                      <span key={tok} className="badge-recognition">{tok}</span>
                    ))}
                  </div>
                </div>
                <DynamicReportChart
                  rows={nlResult.rows}
                  chartType={nlResult.safeQueryPlan?.chartType || "bar"}
                  metricLabel={nlResult.safeQueryPlan?.metric || "count"}
                  onSelectRow={(label) =>
                    openDrilldown(`NL Drill-Down: ${label}`, {
                      ...nlResult.safeQueryPlan?.filters,
                      [nlResult.safeQueryPlan?.dimension || "category"]: label,
                    })
                  }
                />
              </div>
            )}
          </article>
        </div>
      )}

      {/* 5. COMPLIANCE (NAAC/NBA/IQAC) & PROMETHEUS/GRAFANA OBSERVABILITY */}
      {subTab === "compliance" && (
        <div className="analytics-section">
          <article className="panel-card">
            <div className="analytics-toolbar">
              <div>
                <h3>Prometheus <code>/metrics</code> &amp; Grafana Dashboard</h3>
                <p className="muted-caption">
                  Scrape <code>/metrics</code> with Prometheus and import our schema v39 Grafana JSON dashboard.
                </p>
              </div>
              <button type="button" className="btn btn-sm btn-primary" onClick={handleDownloadGrafana}>
                <IconDownload /> Download Grafana Dashboard JSON
              </button>
            </div>
            {prometheusPreview && (
              <pre className="prometheus-preview-box">{prometheusPreview.slice(0, 1400)}</pre>
            )}
          </article>

          <AnalyticsPanel
            complaints={complaints}
            assets={assets}
            budgets={budgets}
            appointments={appointments}
            demoMode={demoMode}
            onToast={onToast}
          />
        </div>
      )}

      {/* DRILL-DOWN TICKET DRAWER */}
      {drilldownOpen && (
        <aside className="drilldown-drawer" aria-label="Chart Drill-Down Ticket List">
          <div className="analytics-toolbar">
            <div>
              <h3>Drill-Down: {drilldownTitle}</h3>
              <p className="muted-caption">{drilldownTickets.length} matching ticket(s)</p>
            </div>
            <div className="analytics-actions-inline">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  exportComplaintsToCsv(drilldownTickets);
                  onToast?.(`Exported ${drilldownTickets.length} drill-down ticket(s) to CSV.`);
                }}
              >
                Export CSV
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  exportComplaintsToJson(drilldownTickets);
                  onToast?.(`Exported ${drilldownTickets.length} drill-down ticket(s) to JSON.`);
                }}
              >
                Export JSON
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setDrilldownOpen(false)}
              >
                Close
              </button>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Category</th>
                  <th>Zone</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {drilldownTickets.map((ticket) => (
                  <tr key={ticket.complaint_id}>
                    <td>
                      <button
                        type="button"
                        className="btn btn-link-sm"
                        onClick={() => onOpenTicket?.(ticket.complaint_id)}
                      >
                        {ticket.complaint_id}
                      </button>
                    </td>
                    <td>{ticket.category}</td>
                    <td>{ticket.campus_zone || ticket.location}</td>
                    <td>{ticket.status}</td>
                    <td>{ticket.priority}</td>
                    <td>{ticket.date_submitted}</td>
                  </tr>
                ))}
                {drilldownTickets.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted-caption">No tickets match this chart slice.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </aside>
      )}
    </section>
  );
}
