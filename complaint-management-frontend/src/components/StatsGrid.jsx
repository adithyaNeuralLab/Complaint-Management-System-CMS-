import {
  IconAlert,
  IconCheckCircle,
  IconClock,
  IconPlay,
} from "./Icons.jsx";

export function StatsGrid({ complaints, activeStatus, onSelectStatus, t }) {
  const total = complaints.length;
  const pending = complaints.filter((c) => c.status === "Pending").length;
  const inProgress = complaints.filter((c) => c.status === "In Progress").length;
  const escalated = complaints.filter((c) => c.status === "Escalated").length;
  const resolved = complaints.filter((c) => c.status === "Resolved").length;
  const overdue = complaints.filter(
    (c) => c.status !== "Resolved" && c.is_overdue
  ).length;

  const resolutionRate = total > 0 ? Math.round((resolved / total) * 100) : 0;

  let resolutionDaysSum = 0;
  let resolvedWithDates = 0;
  for (const c of complaints) {
    if (c.status === "Resolved" && c.date_submitted && c.resolution_date) {
      const start = Date.parse(c.date_submitted);
      const end = Date.parse(c.resolution_date);
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        resolutionDaysSum += (end - start) / (1000 * 60 * 60 * 24);
        resolvedWithDates += 1;
      }
    }
  }
  const avgDays =
    resolvedWithDates > 0
      ? (resolutionDaysSum / resolvedWithDates).toFixed(1)
      : "—";

  const cards = [
    {
      id: "All",
      label: t ? t("stats.total", "Total Complaints") : "Total Complaints",
      value: total,
      hint: `${resolutionRate}% resolution rate`,
      tone: "brand",
      icon: null,
    },
    {
      id: "Pending",
      label: t ? t("stats.pending", "Pending") : "Pending",
      value: pending,
      hint: "Awaiting triage",
      tone: "pending",
      icon: <IconClock size={16} />,
    },
    {
      id: "In Progress",
      label: t ? t("stats.inProgress", "In Progress") : "In Progress",
      value: inProgress,
      hint: "Active investigation",
      tone: "progress",
      icon: <IconPlay size={16} />,
    },
    {
      id: "Escalated",
      label: t ? t("stats.escalated", "Escalated") : "Escalated",
      value: escalated,
      hint: overdue > 0 ? `${overdue} SLA overdue` : "Urgent attention",
      tone: "escalated",
      icon: <IconAlert size={16} />,
    },
    {
      id: "Resolved",
      label: t ? t("stats.resolved", "Resolved") : "Resolved",
      value: resolved,
      hint: avgDays === "—" ? "No resolved dates yet" : `Avg ${avgDays}d turnaround`,
      tone: "resolved",
      icon: <IconCheckCircle size={16} />,
    },
  ];

  return (
    <section aria-label="Complaint summary metrics" className="stats-grid">
      {cards.map((card) => {
        const isActive = activeStatus === card.id;
        return (
          <button
            key={card.id}
            type="button"
            className={`stat-card stat-${card.tone} ${isActive ? "is-active" : ""}`}
            aria-pressed={isActive}
            onClick={() =>
              onSelectStatus(isActive && card.id !== "All" ? "All" : card.id)
            }
          >
            <div className="stat-card-top">
              <span className="stat-label">{card.label}</span>
              {card.icon && <span className="stat-icon">{card.icon}</span>}
            </div>
            <div className="stat-value">{card.value}</div>
            <div className="stat-hint">{card.hint}</div>
          </button>
        );
      })}
    </section>
  );
}
