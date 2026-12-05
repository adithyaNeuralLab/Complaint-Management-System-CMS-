import { useMemo, useState } from "react";
import { CAMPUS_ZONES } from "../constants/complaints.js";

const ZONE_LAYOUT = [
  { name: "Hostel Block B", x: 40, y: 40, w: 190, h: 110, short: "Hostel Block B" },
  { name: "Main Food Court", x: 260, y: 40, w: 180, h: 110, short: "Food Court" },
  { name: "Sports Complex", x: 470, y: 40, w: 190, h: 110, short: "Sports Complex" },
  { name: "Central Library", x: 40, y: 185, w: 190, h: 120, short: "Central Library" },
  { name: "Academic Block A", x: 260, y: 185, w: 180, h: 120, short: "Academic Block A" },
  { name: "IT & Network Center", x: 470, y: 185, w: 190, h: 120, short: "IT Center" },
  { name: "Transport Hub", x: 40, y: 340, w: 190, h: 100, short: "Transport Hub" },
  { name: "Admin Block", x: 260, y: 340, w: 180, h: 100, short: "Admin Block" },
  { name: "Main Gate & Security", x: 470, y: 340, w: 190, h: 100, short: "Main Gate" },
];

export function CampusMapView({ complaints, onViewDetails }) {
  const [selectedZone, setSelectedZone] = useState(CAMPUS_ZONES[0]);

  const zoneStats = useMemo(() => {
    const map = new Map();
    for (const z of CAMPUS_ZONES) {
      map.set(z, { total: 0, open: 0, high: 0, tickets: [] });
    }
    for (const c of complaints) {
      const z = c.campus_zone || "Admin Block";
      const entry = map.get(z) || { total: 0, open: 0, high: 0, tickets: [] };
      entry.total += 1;
      if (c.status !== "Resolved") entry.open += 1;
      if (c.priority === "High" && c.status !== "Resolved") entry.high += 1;
      entry.tickets.push(c);
      map.set(z, entry);
    }
    return map;
  }, [complaints]);

  const selectedData = zoneStats.get(selectedZone) || { total: 0, open: 0, high: 0, tickets: [] };

  return (
    <section aria-label="Campus geographical complaint map" className="map-layout">
      <div className="map-canvas-card">
        <div className="map-header-row">
          <div>
            <h3>Interactive Campus Complaint Heatmap</h3>
            <p className="cell-sub">Click any campus building or zone to inspect open &amp; high-priority hotspots.</p>
          </div>
          <div className="map-legend">
            <span className="legend-item"><span className="legend-dot slice-high" /> Critical Hotspot</span>
            <span className="legend-item"><span className="legend-dot slice-medium" /> Moderate</span>
            <span className="legend-item"><span className="legend-dot slice-low" /> Clear / Low</span>
          </div>
        </div>

        <svg viewBox="0 0 700 480" className="campus-svg" role="img" aria-label="Campus zones map">
          {/* Campus roads */}
          <line x1="20" y1="168" x2="680" y2="168" className="campus-road" />
          <line x1="20" y1="322" x2="680" y2="322" className="campus-road" />
          <line x1="245" y1="20" x2="245" y2="460" className="campus-road" />
          <line x1="455" y1="20" x2="455" y2="460" className="campus-road" />

          {ZONE_LAYOUT.map((zone) => {
            const stats = zoneStats.get(zone.name) || { total: 0, open: 0, high: 0 };
            const tone =
              stats.high > 0 || stats.open >= 2
                ? "zone-high"
                : stats.open === 1
                ? "zone-medium"
                : "zone-low";
            const isSelected = selectedZone === zone.name;

            return (
              <g
                key={zone.name}
                className={`campus-zone-group ${tone} ${isSelected ? "is-selected" : ""}`}
                onClick={() => setSelectedZone(zone.name)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedZone(zone.name);
                  }
                }}
              >
                <rect x={zone.x} y={zone.y} width={zone.w} height={zone.h} rx="14" />
                <text x={zone.x + 14} y={zone.y + 30} className="zone-title">
                  {zone.short}
                </text>
                <text x={zone.x + 14} y={zone.y + 56} className="zone-sub">
                  {stats.open} open · {stats.total} total
                </text>
                {stats.high > 0 && (
                  <g transform={`translate(${zone.x + 14}, ${zone.y + 72})`}>
                    <rect width="84" height="22" rx="11" className="zone-alert-pill" />
                    <text x="10" y="15" className="zone-alert-text">
                      {stats.high} High Alert
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <aside className="map-sidebar-card">
        <h3>{selectedZone}</h3>
        <div className="map-zone-kpis">
          <div className="map-kpi-pill">
            <strong>{selectedData.open}</strong>
            <span>Open</span>
          </div>
          <div className="map-kpi-pill">
            <strong>{selectedData.high}</strong>
            <span>High</span>
          </div>
          <div className="map-kpi-pill">
            <strong>{selectedData.total}</strong>
            <span>Total</span>
          </div>
        </div>

        <div className="map-tickets-list">
          {selectedData.tickets.length === 0 ? (
            <p className="cell-sub">No complaints reported in this zone.</p>
          ) : (
            selectedData.tickets.map((t) => (
              <button
                key={t.complaint_id}
                type="button"
                className="map-ticket-item"
                onClick={() => onViewDetails(t)}
              >
                <div className="kanban-card-top">
                  <strong>{t.complaint_id}</strong>
                  <span className={`badge badge-priority-${t.priority.toLowerCase()}`}>{t.priority}</span>
                </div>
                <p className="kanban-card-desc">{t.description}</p>
                <span className="cell-sub">{t.status} · {t.location || t.category}</span>
              </button>
            ))
          )}
        </div>
      </aside>
    </section>
  );
}
