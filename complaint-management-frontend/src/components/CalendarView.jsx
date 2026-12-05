import { useMemo, useState } from "react";
import { IconClock, IconStatus } from "./Icons.jsx";

function formatYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function CalendarView({ complaints, onViewDetails }) {
  const [mode, setMode] = useState("month"); // day | week | month
  const [anchorDate, setAnchorDate] = useState(() => new Date());

  const dateIndex = useMemo(() => {
    const map = new Map();
    for (const c of complaints) {
      const sub = c.date_submitted;
      if (sub) {
        const list = map.get(sub) || [];
        list.push({ type: "submitted", complaint: c });
        map.set(sub, list);
      }
      if (c.sla_due_at && c.status !== "Resolved") {
        const slaDay = c.sla_due_at.slice(0, 10);
        const list = map.get(slaDay) || [];
        list.push({ type: "sla", complaint: c });
        map.set(slaDay, list);
      }
    }
    return map;
  }, [complaints]);

  const shiftDate = (delta) => {
    setAnchorDate((prev) => {
      const next = new Date(prev);
      if (mode === "month") next.setMonth(next.getMonth() + delta);
      else if (mode === "week") next.setDate(next.getDate() + delta * 7);
      else next.setDate(next.getDate() + delta);
      return next;
    });
  };

  const monthCells = useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(new Date(year, month, day));
    }
    return cells;
  }, [anchorDate]);

  const weekDays = useMemo(() => {
    const start = new Date(anchorDate);
    start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [anchorDate]);

  const selectedYmd = formatYmd(anchorDate);
  const dayEvents = dateIndex.get(selectedYmd) || [];

  const headingLabel =
    mode === "month"
      ? anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })
      : mode === "week"
      ? `Week of ${formatYmd(weekDays[0])}`
      : anchorDate.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <section aria-label="Calendar complaint monitor" className="calendar-section">
      <div className="calendar-toolbar">
        <div className="calendar-nav-group">
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => shiftDate(-1)}>
            ← Prev
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAnchorDate(new Date())}>
            Today
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => shiftDate(1)}>
            Next →
          </button>
          <h3 className="calendar-heading">{headingLabel}</h3>
        </div>

        <div className="view-tabs" role="tablist" aria-label="Calendar granularity">
          {["day", "week", "month"].map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className="view-tab-btn"
              onClick={() => setMode(m)}
            >
              {m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {mode === "month" && (
        <div className="calendar-month-grid">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="calendar-weekday-head">{d}</div>
          ))}
          {monthCells.map((cellDate, idx) => {
            if (!cellDate) {
              return <div key={`empty-${idx}`} className="calendar-cell is-empty" />;
            }
            const ymd = formatYmd(cellDate);
            const events = dateIndex.get(ymd) || [];
            const isSelected = ymd === selectedYmd;

            return (
              <div
                key={ymd}
                className={`calendar-cell ${isSelected ? "is-today-selected" : ""}`}
              >
                <button
                  type="button"
                  className="calendar-day-num"
                  onClick={() => {
                    setAnchorDate(cellDate);
                    setMode("day");
                  }}
                >
                  {cellDate.getDate()}
                </button>
                <div className="calendar-events-stack">
                  {events.slice(0, 3).map((ev, eIdx) => (
                    <button
                      key={`${ev.complaint.complaint_id}-${ev.type}-${eIdx}`}
                      type="button"
                      className={`calendar-event-pill ${
                        ev.type === "sla" ? "pill-sla" : `pill-status-${ev.complaint.status.toLowerCase().replace(/\s+/g, "-")}`
                      }`}
                      onClick={() => onViewDetails(ev.complaint)}
                      title={`${ev.type === "sla" ? "SLA Due" : "Submitted"}: ${ev.complaint.complaint_id} (${ev.complaint.category})`}
                    >
                      {ev.type === "sla" ? "SLA " : ""}
                      {ev.complaint.complaint_id}
                    </button>
                  ))}
                  {events.length > 3 && (
                    <span className="cell-sub">+{events.length - 3} more</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === "week" && (
        <div className="calendar-week-grid">
          {weekDays.map((dayDate) => {
            const ymd = formatYmd(dayDate);
            const events = dateIndex.get(ymd) || [];
            return (
              <div key={ymd} className="calendar-week-col">
                <div className="calendar-week-head">
                  <strong>{dayDate.toLocaleDateString(undefined, { weekday: "short" })}</strong>
                  <span className="cell-sub">{ymd}</span>
                </div>
                <div className="calendar-week-events">
                  {events.length === 0 ? (
                    <p className="cell-sub">No tickets</p>
                  ) : (
                    events.map((ev, i) => (
                      <button
                        key={i}
                        type="button"
                        className="calendar-week-card"
                        onClick={() => onViewDetails(ev.complaint)}
                      >
                        <div className="kanban-card-top">
                          <strong>{ev.complaint.complaint_id}</strong>
                          <span className="meta-chip">{ev.type === "sla" ? "SLA Due" : "Submitted"}</span>
                        </div>
                        <span className="cell-sub">{ev.complaint.category} · {ev.complaint.status}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === "day" && (
        <div className="calendar-day-list">
          {dayEvents.length === 0 ? (
            <p className="empty-state-subtitle">No submissions or SLA deadlines on {selectedYmd}.</p>
          ) : (
            dayEvents.map((ev, idx) => (
              <div key={idx} className="calendar-day-row">
                <div>
                  <div className="detail-header-badges">
                    <span className="detail-id-chip">{ev.complaint.complaint_id}</span>
                    <span className="meta-chip">
                      {ev.type === "sla" ? <><IconClock size={12} /> SLA Deadline</> : "Submitted"}
                    </span>
                    <span className={`badge badge-status-${ev.complaint.status.toLowerCase().replace(/\s+/g, "-")}`}>
                      <IconStatus status={ev.complaint.status} />
                      <span>{ev.complaint.status}</span>
                    </span>
                  </div>
                  <p className="calendar-day-desc">{ev.complaint.description}</p>
                  <span className="cell-sub">
                    {ev.complaint.category} · {ev.complaint.campus_zone || ev.complaint.location || "Campus"} · Assigned to {ev.complaint.assigned_to}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => onViewDetails(ev.complaint)}
                >
                  Open Ticket
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
