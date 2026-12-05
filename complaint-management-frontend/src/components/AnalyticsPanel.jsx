import { CATEGORIES, PRIORITIES, STATUSES } from "../constants/complaints.js";
import { IconStar } from "./Icons.jsx";

export function AnalyticsPanel({ complaints }) {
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

  const maxCategoryCount = Math.max(
    1,
    ...categoryCounts.map((item) => item.count)
  );

  // Assignee workload
  const workloadMap = new Map();
  for (const c of complaints) {
    const key = c.assigned_to || "Unassigned";
    const entry = workloadMap.get(key) || { name: key, open: 0, resolved: 0 };
    if (c.status === "Resolved") {
      entry.resolved += 1;
    } else {
      entry.open += 1;
    }
    workloadMap.set(key, entry);
  }
  const workloads = Array.from(workloadMap.values()).sort(
    (a, b) => b.open + b.resolved - (a.open + a.resolved)
  );

  // Satisfaction & resolution stats
  const rated = complaints.filter(
    (c) => typeof c.rating === "number" && c.rating >= 1
  );
  const avgRating =
    rated.length > 0
      ? (rated.reduce((acc, c) => acc + c.rating, 0) / rated.length).toFixed(1)
      : "—";

  const resolvedCount =
    statusCounts.find((s) => s.label === "Resolved")?.count || 0;
  const resolutionRate =
    total > 0 ? Math.round((resolvedCount / total) * 100) : 0;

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
  const avgDays = daysCount > 0 ? (daysSum / daysCount).toFixed(1) : "—";

  return (
    <section aria-label="Complaint analytics and insights" className="analytics-grid">
      <div className="analytics-card analytics-summary-card">
        <h2>Performance Summary</h2>
        <div className="analytics-kpi-pair">
          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Resolution Rate</span>
            <span className="analytics-kpi-value">{resolutionRate}%</span>
            <div
              className="progress-track"
              role="progressbar"
              aria-valuenow={resolutionRate}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Resolution rate"
            >
              <div
                className="progress-fill"
                style={{ width: `${resolutionRate}%` }}
              />
            </div>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Avg Turnaround</span>
            <span className="analytics-kpi-value">
              {avgDays === "—" ? "—" : `${avgDays} days`}
            </span>
            <span className="cell-sub">
              Based on {daysCount} resolved ticket{daysCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="analytics-kpi-box">
            <span className="analytics-kpi-label">Student Satisfaction</span>
            <span className="analytics-kpi-value rating-inline">
              <IconStar filled={rated.length > 0} size={20} />
              <span>{avgRating === "—" ? "—" : `${avgRating} / 5`}</span>
            </span>
            <span className="cell-sub">
              {rated.length} rating{rated.length === 1 ? "" : "s"} submitted
            </span>
          </div>
        </div>
      </div>

      <div className="analytics-card">
        <h2>Complaints by Category</h2>
        {categoryCounts.length === 0 ? (
          <p className="cell-sub">No complaint records available.</p>
        ) : (
          <ul className="bar-list">
            {categoryCounts.map((item) => {
              const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
              const widthPct = Math.round((item.count / maxCategoryCount) * 100);
              return (
                <li key={item.label} className="bar-row">
                  <div className="bar-row-label">
                    <span>{item.label}</span>
                    <span className="bar-row-count">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="bar-track">
                    <div
                      className="bar-fill bar-fill-brand"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="analytics-card">
        <h2>Priority &amp; Status Mix</h2>

        <h3 className="analytics-subhead">Priority Distribution</h3>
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
              <span>
                {item.label}: <strong>{item.count}</strong>
              </span>
            </li>
          ))}
        </ul>

        <h3 className="analytics-subhead">Status Breakdown</h3>
        <ul className="bar-list">
          {statusCounts.map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <li key={item.label} className="bar-row">
                <div className="bar-row-label">
                  <span>{item.label}</span>
                  <span className="bar-row-count">
                    {item.count} ({pct}%)
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className={`bar-fill bar-fill-${item.slug}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="analytics-card">
        <h2>Department Workload</h2>
        {workloads.length === 0 ? (
          <p className="cell-sub">No assignments yet.</p>
        ) : (
          <table className="workload-table">
            <thead>
              <tr>
                <th scope="col">Assignee / Team</th>
                <th scope="col">Open</th>
                <th scope="col">Resolved</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {workloads.map((w) => (
                <tr key={w.name}>
                  <td>{w.name}</td>
                  <td>{w.open}</td>
                  <td>{w.resolved}</td>
                  <td>
                    <strong>{w.open + w.resolved}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
