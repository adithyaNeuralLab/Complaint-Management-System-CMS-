import { useMemo, useState } from "react";
import {
  CATEGORIES,
  PRIORITIES,
  STATUSES,
  buildLocalComplianceReport,
  detectLocalRecurring,
  exportComplaintsToExcel,
  exportComplaintsToPdf,
  exportCompliancePdf,
  forecastLocalWorkload,
} from "../constants/complaints.js";
import { governanceApi } from "../services/apiClient.js";
import { IconDownload, IconStar } from "./Icons.jsx";

export function AnalyticsPanel({ complaints, assets = [], budgets = [], appointments = [], demoMode, onToast }) {
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [deptFilter, setDeptFilter] = useState("All");
  const [complianceFramework, setComplianceFramework] = useState("NAAC");

  const departments = useMemo(
    () => Array.from(new Set(complaints.map((c) => c.department).filter(Boolean))),
    [complaints]
  );

  const reportFiltered = useMemo(() => {
    return complaints.filter((c) => {
      if (deptFilter !== "All" && c.department !== deptFilter) return false;
      if (dateFrom && c.date_submitted && c.date_submitted < dateFrom) return false;
      if (dateTo && c.date_submitted && c.date_submitted > dateTo) return false;
      return true;
    });
  }, [complaints, deptFilter, dateFrom, dateTo]);

  const total = complaints.length;

  const statusCounts = STATUSES.map((status) => ({
    label: status,
    count: complaints.filter((c) => c.status === status).length,
    slug: status.toLowerCase().replace(/\s+/g, "-"),
  }));

  const priorityCounts = PRIORITIES.map((priority) => ({
    label: priority,
    count: complaints.filter((c) => c.priority === priority).length,
    slug: priority.toLowerCase(),
  }));

  const categoryCounts = CATEGORIES.map((category) => ({
    label: category,
    count: complaints.filter((c) => c.category === category).length,
  }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);

  const maxCategoryCount = Math.max(1, ...categoryCounts.map((item) => item.count));

  // Department Performance & Satisfaction
  const deptMap = new Map();
  for (const c of complaints) {
    const key = c.department || c.assigned_to || "General";
    const entry = deptMap.get(key) || {
      name: key,
      open: 0,
      resolved: 0,
      overdue: 0,
      ratingSum: 0,
      ratingCount: 0,
    };
    if (c.status === "Resolved") entry.resolved += 1;
    else {
      entry.open += 1;
      if (c.is_overdue) entry.overdue += 1;
    }
    const r = c.survey?.overall ?? c.rating;
    if (typeof r === "number" && r >= 1) {
      entry.ratingSum += r;
      entry.ratingCount += 1;
    }
    deptMap.set(key, entry);
  }
  const deptStats = Array.from(deptMap.values()).sort(
    (a, b) => b.open + b.resolved - (a.open + a.resolved)
  );

  // Trend series by submission date
  const trendSeries = useMemo(() => {
    const byDate = new Map();
    for (const c of complaints) {
      const d = c.date_submitted;
      if (!d) continue;
      const e = byDate.get(d) || { date: d, submitted: 0, resolved: 0 };
      e.submitted += 1;
      if (c.status === "Resolved") e.resolved += 1;
      byDate.set(d, e);
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [complaints]);

  const rated = complaints.filter((c) => typeof (c.survey?.overall ?? c.rating) === "number");
  const avgRating =
    rated.length > 0
      ? (rated.reduce((acc, c) => acc + (c.survey?.overall ?? c.rating), 0) / rated.length).toFixed(1)
      : "—";

  const resolvedCount = statusCounts.find((s) => s.label === "Resolved")?.count || 0;
  const escalatedCount = statusCounts.find((s) => s.label === "Escalated")?.count || 0;
  const overdueOpen = complaints.filter((c) => c.status !== "Resolved" && c.is_overdue).length;
  const resolutionRate = total > 0 ? Math.round((resolvedCount / total) * 100) : 0;
  const escalationRate = total > 0 ? Math.round((escalatedCount / total) * 100) : 0;
  const slaCompliance =
    total > 0 ? Math.round(((total - overdueOpen) / total) * 100) : 100;

  let daysSum = 0;
  let daysCount = 0;
  for (const c of complaints) {
    if (c.status === "Resolved" && c.date_submitted && c.resolution_date) {
      const start = Date.parse(c.date_submitted);
      const end = Date.parse(c.resolution_date);
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        daysSum += (end - start) / (1000 * 60 * 60 * 24);
        daysCount += 1;
      }
    }
  }
  const workloadForecast = useMemo(() => forecastLocalWorkload(complaints), [complaints]);
  const recurringPatterns = useMemo(() => detectLocalRecurring(complaints), [complaints]);

  const staffScores = useMemo(() => {
    const byStaff = new Map();
    for (const c of complaints) {
      const name = c.assigned_to || "College Administration";
      const cur = byStaff.get(name) || { name, assigned: 0, resolved: 0, overdue: 0, ratingSum: 0, ratingCount: 0 };
      cur.assigned += 1;
      if (c.status === "Resolved") cur.resolved += 1;
      else if (c.is_overdue) cur.overdue += 1;
      const r = c.survey?.overall ?? c.rating;
      if (typeof r === "number" && r >= 1) {
        cur.ratingSum += r;
        cur.ratingCount += 1;
      }
      byStaff.set(name, cur);
    }
    return Array.from(byStaff.values()).map((s) => {
      const resRate = s.assigned ? Math.round((s.resolved / s.assigned) * 100) : 100;
      const avgR = s.ratingCount ? Number((s.ratingSum / s.ratingCount).toFixed(1)) : 4.4;
      const eff = Math.max(40, Math.min(99, Math.round(resRate * 0.65 + avgR * 7 - s.overdue * 8)));
      return { ...s, resRate, avgR, eff };
    });
  }, [complaints]);

  const avgDays = daysCount > 0 ? (daysSum / daysCount).toFixed(1) : "—";

  const handleExportCompliance = async () => {
    const report = demoMode
      ? buildLocalComplianceReport(complianceFramework, complaints, assets, budgets, appointments)
      : await governanceApi
          .getComplianceReport(complianceFramework)
          .catch(() => buildLocalComplianceReport(complianceFramework, complaints, assets, budgets, appointments));
    exportCompliancePdf(report);
    onToast?.(`Exported ${complianceFramework} institutional audit PDF.`, "info");
  };

  return (
    <section aria-label="Complaint analytics and reports" className="analytics-grid">
      {/* Custom PDF & Excel Report Generator */}
      <div className="analytics-card analytics-summary-card">
        <div className="report-builder-row">
          <div>
            <h2>Custom PDF &amp; Excel Report Generator</h2>
            <p className="cell-sub">
              Filter by date range and department to export executive PDF or Excel (.xlsx) reports.
            </p>
          </div>
          <div className="report-controls">
            <label className="filter-select-group">
              <span className="filter-label">From</span>
              <input
                type="date"
                className="filter-select"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </label>
            <label className="filter-select-group">
              <span className="filter-label">To</span>
              <input
                type="date"
                className="filter-select"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </label>
            <label className="filter-select-group">
              <span className="filter-label">Department</span>
              <select
                className="filter-select"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
              >
                <option value="All">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={reportFiltered.length === 0}
              onClick={() => {
                exportComplaintsToPdf(reportFiltered, {
                  dateFrom,
                  dateTo,
                  department: deptFilter,
                });
                onToast?.(`Generated PDF report (${reportFiltered.length} records).`, "info");
              }}
            >
              <IconDownload size={15} />
              <span>Export PDF ({reportFiltered.length})</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={reportFiltered.length === 0}
              onClick={async () => {
                await exportComplaintsToExcel(reportFiltered);
                onToast?.(`Generated Excel report (${reportFiltered.length} records).`, "info");
              }}
            >
              <IconDownload size={15} />
              <span>Export Excel</span>
            </button>
            <select
              aria-label="Accreditation compliance framework"
              className="filter-select"
              value={complianceFramework}
              onChange={(e) => setComplianceFramework(e.target.value)}
            >
              <option value="NAAC">NAAC Report</option>
              <option value="NBA">NBA Report</option>
              <option value="IQAC">IQAC Audit</option>
            </select>
            <button type="button" className="btn btn-secondary" onClick={handleExportCompliance}>
              <IconDownload size={15} />
              <span>{complianceFramework} PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="analytics-card analytics-summary-card">
        <h2>SLA, Resolution &amp; Escalation KPIs</h2>
        <div className="analytics-kpi-pair">
          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Resolution Rate</span>
            <span className="analytics-kpi-value">{resolutionRate}%</span>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${resolutionRate}%` }} />
            </div>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">SLA Compliance</span>
            <span className="analytics-kpi-value">{slaCompliance}%</span>
            <span className="cell-sub">{overdueOpen} currently overdue</span>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Avg Turnaround</span>
            <span className="analytics-kpi-value">
              {avgDays === "—" ? "—" : `${avgDays} days`}
            </span>
            <span className="cell-sub">Across {daysCount} resolved tickets</span>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Escalation Rate</span>
            <span className="analytics-kpi-value">{escalationRate}%</span>
            <span className="cell-sub">{escalatedCount} escalated ticket(s)</span>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Avg Satisfaction</span>
            <span className="analytics-kpi-value rating-inline">
              <IconStar filled={rated.length > 0} size={20} />
              <span>{avgRating === "—" ? "—" : `${avgRating} / 5`}</span>
            </span>
            <span className="cell-sub">{rated.length} survey(s)</span>
          </div>
        </div>
      </div>

      {/* Submission Trend Chart */}
      <div className="analytics-card">
        <h2>Daily Complaint Trend</h2>
        {trendSeries.length === 0 ? (
          <p className="cell-sub">No trend data available.</p>
        ) : (
          <div className="trend-bars-wrap">
            {trendSeries.map((pt) => {
              const maxDay = Math.max(1, ...trendSeries.map((x) => x.submitted));
              const hPct = Math.round((pt.submitted / maxDay) * 100);
              return (
                <div key={pt.date} className="trend-col" title={`${pt.date}: ${pt.submitted} submitted, ${pt.resolved} resolved`}>
                  <span className="cell-sub">{pt.submitted}</span>
                  <div className="trend-bar-track">
                    <div className="trend-bar-fill" style={{ height: `${hPct}%` }} />
                  </div>
                  <span className="trend-date">{pt.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Category Breakdown */}
      <div className="analytics-card">
        <h2>Recurring Issues by Category</h2>
        <ul className="bar-list">
          {categoryCounts.map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            const widthPct = Math.round((item.count / maxCategoryCount) * 100);
            return (
              <li key={item.label} className="bar-row">
                <div className="bar-row-label">
                  <span>{item.label}</span>
                  <span className="bar-row-count">{item.count} ({pct}%)</span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill bar-fill-brand" style={{ width: `${widthPct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Priority & Status */}
      <div className="analytics-card">
        <h2>Priority &amp; Status Mix</h2>
        <div className="segmented-bar" aria-label="Priority breakdown">
          {priorityCounts.map((item) => {
            const pct = total > 0 ? (item.count / total) * 100 : 0;
            if (pct === 0) return null;
            return (
              <div
                key={item.label}
                className={`segmented-slice slice-${item.slug}`}
                style={{ width: `${pct}%` }}
                title={`${item.label}: ${item.count}`}
              />
            );
          })}
        </div>
        <ul className="legend-list">
          {priorityCounts.map((item) => (
            <li key={item.label} className="legend-item">
              <span className={`legend-dot slice-${item.slug}`} />
              <span>{item.label}: <strong>{item.count}</strong></span>
            </li>
          ))}
        </ul>

        <ul className="bar-list">
          {statusCounts.map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <li key={item.label} className="bar-row">
                <div className="bar-row-label">
                  <span>{item.label}</span>
                  <span className="bar-row-count">{item.count} ({pct}%)</span>
                </div>
                <div className="bar-track">
                  <div className={`bar-fill bar-fill-${item.slug}`} style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Department Performance & Satisfaction */}
      <div className="analytics-card">
        <h2>Department Performance &amp; Satisfaction</h2>
        <table className="workload-table">
          <thead>
            <tr>
              <th scope="col">Department</th>
              <th scope="col">Open</th>
              <th scope="col">Overdue</th>
              <th scope="col">Resolved</th>
              <th scope="col">Rating</th>
            </tr>
          </thead>
          <tbody>
            {deptStats.map((d) => (
              <tr key={d.name}>
                <td>{d.name}</td>
                <td>{d.open}</td>
                <td className={d.overdue > 0 ? "sla-overdue-text" : ""}>{d.overdue}</td>
                <td>{d.resolved}</td>
                <td>
                  {d.ratingCount > 0 ? `${(d.ratingSum / d.ratingCount).toFixed(1)} ★` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Staff Performance Evaluation */}
      <div className="analytics-card">
        <h2>Faculty &amp; Staff Performance Evaluation</h2>
        <table className="workload-table">
          <thead>
            <tr>
              <th scope="col">Assignee</th>
              <th scope="col">Total</th>
              <th scope="col">Resolved</th>
              <th scope="col">Rating</th>
              <th scope="col">Efficiency</th>
            </tr>
          </thead>
          <tbody>
            {staffScores.map((s) => (
              <tr key={s.name}>
                <td>{s.name}</td>
                <td>{s.assigned}</td>
                <td>{s.resolved} ({s.resRate}%)</td>
                <td>{s.avgR} ★</td>
                <td><strong>{s.eff}%</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Department Workload Forecasting & Recurring Corrective Measures */}
      <div className="analytics-card">
        <h2>Workload Forecasting &amp; Recurring Root Causes</h2>
        <div className="bulletin-list">
          {workloadForecast.slice(0, 4).map((w) => (
            <div key={w.department} className="bulletin-card">
              <div className="bulletin-top">
                <strong>{w.department}</strong>
                <span className="meta-chip">Next 7d Est: {w.projectedNext7d} · Load {w.saturationIndex}%</span>
              </div>
              <p className="cell-sub">{w.staffingAdvice}</p>
            </div>
          ))}
          {recurringPatterns.slice(0, 3).map((rec) => (
            <div key={`${rec.category}-${rec.zone}`} className="bulletin-card">
              <strong>Recurring: {rec.category} @ {rec.zone} ({rec.count} tickets)</strong>
              <p className="cell-sub">{rec.permanentMeasure}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
