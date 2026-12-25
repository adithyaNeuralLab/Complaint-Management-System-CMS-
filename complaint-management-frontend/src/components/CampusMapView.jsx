import { useCallback, useEffect, useMemo, useState } from "react";
import { CAMPUS_ZONES } from "../constants/complaints.js";
import { iotAssetApi } from "../services/apiClient.js";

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

const DEMO_FLOOR_PLANS = [
  {
    planId: "FP-BLOCK-B-F2",
    building: "Hostel Block B",
    floorLabel: "Floor 2",
    campusZone: "Hostel Block B",
    format: "svg",
    rooms: [
      { roomCode: "HB-204", label: "Room HB-204 (East Wing)", category: "Hostel", x: 30, y: 30, w: 160, h: 105 },
      { roomCode: "HB-208", label: "Room HB-208 (Utility Wing)", category: "Hostel", x: 220, y: 30, w: 160, h: 105 },
      { roomCode: "HB-WASH-2", label: "Wing 2 Washroom & Geyser", category: "Hostel", x: 410, y: 30, w: 160, h: 105 },
    ],
  },
];

const DEMO_SENSORS = [
  { deviceId: "SENS-WTR-B01", name: "Block B Water Tank", sensorType: "water_level", unit: "%", campusZone: "Hostel Block B", roomCode: "HB-204", status: "Online", lastValue: 68, mapCoords: { x: 110, y: 90 } },
  { deviceId: "SENS-TMP-SRV01", name: "IT Server Room Temp", sensorType: "temperature", unit: "°C", campusZone: "IT & Network Center", roomCode: "IT-SRV1", status: "Online", lastValue: 22.4, mapCoords: { x: 540, y: 235 } },
  { deviceId: "SENS-WIFI-LIB02", name: "Library 2F Wi-Fi AP", sensorType: "wifi_ap", unit: "%", campusZone: "Central Library", roomCode: "LIB-202", status: "Online", lastValue: 99, mapCoords: { x: 165, y: 265 } },
];

export function CampusMapView({
  complaints = [],
  currentUser,
  accessToken,
  demoMode,
  onViewDetails,
  onReportAtRoom,
  onToast,
}) {
  const [mapMode, setMapMode] = useState("campus"); // "campus" | "indoor"
  const [selectedZone, setSelectedZone] = useState(CAMPUS_ZONES[0]);
  const [showSensorOverlay, setShowSensorOverlay] = useState(true);
  const [clusterMarkers, setClusterMarkers] = useState(true);

  const [sensors, setSensors] = useState([]);
  const [floorPlans, setFloorPlans] = useState([]);
  const [activePlanId, setActivePlanId] = useState("");
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    building: "Academic Block A",
    floorLabel: "Floor 1",
    campusZone: "Academic Block A",
    format: "geojson",
    roomCode: "AA-101",
    roomLabel: "Lecture Hall AA-101",
    roomCategory: "Classroom",
    rawContent: "",
  });

  const canUploadFloorPlan =
    demoMode ||
    ["Department Coordinator", "Warden", "HOD", "Administrator", "Super Administrator"].includes(
      currentUser?.role
    );

  const loadMapAssets = useCallback(async () => {
    if (demoMode) {
      setSensors(DEMO_SENSORS);
      setFloorPlans(DEMO_FLOOR_PLANS);
      setActivePlanId((prev) => prev || DEMO_FLOOR_PLANS[0].planId);
      return;
    }
    try {
      const [devRes, fpRes] = await Promise.all([
        iotAssetApi.listDevices().catch(() => ({ devices: DEMO_SENSORS })),
        iotAssetApi.listFloorPlans().catch(() => ({ floorPlans: DEMO_FLOOR_PLANS })),
      ]);
      const devs = devRes.devices || [];
      const fps = fpRes.floorPlans || [];
      setSensors(devs);
      setFloorPlans(fps);
      if (fps.length > 0) {
        setActivePlanId((prev) => prev || fps[0].planId);
      }
    } catch {
      setSensors(DEMO_SENSORS);
      setFloorPlans(DEMO_FLOOR_PLANS);
    }
  }, [demoMode]);

  useEffect(() => {
    loadMapAssets();
  }, [loadMapAssets]);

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

  const activePlan = useMemo(
    () => floorPlans.find((f) => f.planId === activePlanId) || floorPlans[0] || null,
    [floorPlans, activePlanId]
  );

  const selectedData = zoneStats.get(selectedZone) || { total: 0, open: 0, high: 0, tickets: [] };
  const zoneSensors = useMemo(
    () => sensors.filter((s) => s.campusZone === selectedZone),
    [sensors, selectedZone]
  );

  const roomTickets = useMemo(() => {
    if (!selectedRoom) return [];
    const code = selectedRoom.roomCode.toLowerCase();
    return complaints.filter((c) =>
      `${c.location || ""} ${c.description || ""} ${c.asset_id || ""}`.toLowerCase().includes(code)
    );
  }, [complaints, selectedRoom]);

  const roomSensors = useMemo(() => {
    if (!selectedRoom) return [];
    return sensors.filter(
      (s) => s.roomCode?.toLowerCase() === selectedRoom.roomCode.toLowerCase()
    );
  }, [sensors, selectedRoom]);

  const handleUploadFloorPlan = async (e) => {
    e.preventDefault();
    let parsedGeoJson = null;
    if (uploadForm.format === "geojson" && uploadForm.rawContent.trim()) {
      try {
        parsedGeoJson = JSON.parse(uploadForm.rawContent);
      } catch {
        onToast?.("Invalid GeoJSON syntax", "error");
        return;
      }
    }
    const payload = {
      building: uploadForm.building,
      floorLabel: uploadForm.floorLabel,
      campusZone: uploadForm.campusZone,
      format: uploadForm.format,
      svgContent: uploadForm.format === "svg" ? uploadForm.rawContent : "",
      geoJson: parsedGeoJson,
      rooms: [
        {
          roomCode: uploadForm.roomCode,
          label: uploadForm.roomLabel,
          category: uploadForm.roomCategory,
          x: 40,
          y: 40,
          w: 200,
          h: 110,
        },
      ],
    };

    if (demoMode || !accessToken) {
      const created = { planId: `FP-DEMO-${Date.now().toString().slice(-3)}`, ...payload };
      setFloorPlans((prev) => [created, ...prev]);
      setActivePlanId(created.planId);
      setShowUploadForm(false);
      onToast?.(`Uploaded ${uploadForm.format.toUpperCase()} floor plan (Demo).`);
      return;
    }

    try {
      const res = await iotAssetApi.uploadFloorPlan(accessToken, payload);
      setFloorPlans((prev) => [res.floorPlan, ...prev]);
      setActivePlanId(res.floorPlan.planId);
      setShowUploadForm(false);
      onToast?.(`Uploaded indoor floor plan ${res.floorPlan.building} (${res.floorPlan.floorLabel}).`);
    } catch (err) {
      onToast?.(err.message || "Floor plan upload failed", "error");
    }
  };

  return (
    <section aria-label="Campus geographical complaint map" className="map-layout">
      <div className="map-canvas-card">
        <div className="map-header-row">
          <div>
            <h3>Interactive Campus Heatmap &amp; Indoor Floor Plans</h3>
            <p className="cell-sub">
              Toggle marker clustering, live IoT sensor overlays, or switch to clickable indoor SVG/GeoJSON rooms.
            </p>
          </div>
          <div className="analytics-actions-inline">
            <button
              type="button"
              className={`btn btn-sm ${mapMode === "campus" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setMapMode("campus")}
            >
              Campus Overview
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mapMode === "indoor" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setMapMode("indoor")}
            >
              Indoor Floor Plans ({floorPlans.length})
            </button>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={showSensorOverlay}
                onChange={(e) => setShowSensorOverlay(e.target.checked)}
              />
              Live Sensors
            </label>
            {mapMode === "campus" && (
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={clusterMarkers}
                  onChange={(e) => setClusterMarkers(e.target.checked)}
                />
                Cluster Pins
              </label>
            )}
          </div>
        </div>

        {/* OUTDOOR CAMPUS MAP WITH CLUSTERING & LIVE IOT SENSOR OVERLAYS */}
        {mapMode === "campus" && (
          <svg viewBox="0 0 700 480" className="campus-svg" role="img" aria-label="Campus zones map">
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
                  <text x={zone.x + 14} y={zone.y + 54} className="zone-sub">
                    {stats.open} open · {stats.total} total
                  </text>

                  {/* Marker Cluster Badge */}
                  {clusterMarkers && stats.open > 0 && (
                    <g transform={`translate(${zone.x + zone.w - 38}, ${zone.y + 14})`}>
                      <circle cx="14" cy="14" r="14" fill={stats.high > 0 ? "#dc2626" : "#2563eb"} />
                      <text x="14" y="19" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="700">
                        {stats.open}
                      </text>
                    </g>
                  )}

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

            {/* Live IoT Sensor Overlay Markers */}
            {showSensorOverlay &&
              sensors.map((s) => (
                <g
                  key={s.deviceId}
                  transform={`translate(${s.mapCoords?.x || 120}, ${s.mapCoords?.y || 120})`}
                  onClick={() => setSelectedZone(s.campusZone)}
                  style={{ cursor: "pointer" }}
                >
                  <circle
                    cx="0"
                    cy="0"
                    r="11"
                    fill={s.status === "Alert" ? "#ef4444" : "#10b981"}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <title>{`${s.name}: ${s.lastValue ?? "—"} ${s.unit} (${s.status})`}</title>
                </g>
              ))}
          </svg>
        )}

        {/* INDOOR FLOOR PLANS (SVG / GEOJSON + CLICKABLE ROOMS + QR REPORT HERE) */}
        {mapMode === "indoor" && (
          <div className="indoor-floorplan-wrap">
            <div className="analytics-toolbar" style={{ marginBottom: "0.75rem" }}>
              <select
                aria-label="Select indoor floor plan"
                value={activePlan?.planId || ""}
                onChange={(e) => {
                  setActivePlanId(e.target.value);
                  setSelectedRoom(null);
                }}
              >
                {floorPlans.map((fp) => (
                  <option key={fp.planId} value={fp.planId}>
                    {fp.building} — {fp.floorLabel} ({fp.format.toUpperCase()})
                  </option>
                ))}
              </select>
              {canUploadFloorPlan && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowUploadForm((v) => !v)}
                >
                  {showUploadForm ? "Cancel Upload" : "Upload SVG / GeoJSON Plan"}
                </button>
              )}
            </div>

            {showUploadForm && (
              <form className="report-builder-form" style={{ marginBottom: "0.9rem" }} onSubmit={handleUploadFloorPlan}>
                <div className="form-row-2">
                  <input
                    type="text"
                    required
                    placeholder="Building Name"
                    value={uploadForm.building}
                    onChange={(e) => setUploadForm((p) => ({ ...p, building: e.target.value }))}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Floor Label (e.g., Floor 1)"
                    value={uploadForm.floorLabel}
                    onChange={(e) => setUploadForm((p) => ({ ...p, floorLabel: e.target.value }))}
                  />
                  <select
                    value={uploadForm.format}
                    onChange={(e) => setUploadForm((p) => ({ ...p, format: e.target.value }))}
                  >
                    <option value="svg">SVG Floor Plan</option>
                    <option value="geojson">GeoJSON Floor Plan</option>
                  </select>
                </div>
                <div className="form-row-2">
                  <input
                    type="text"
                    required
                    placeholder="Initial Room Code (e.g., AA-101)"
                    value={uploadForm.roomCode}
                    onChange={(e) => setUploadForm((p) => ({ ...p, roomCode: e.target.value }))}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Room Label"
                    value={uploadForm.roomLabel}
                    onChange={(e) => setUploadForm((p) => ({ ...p, roomLabel: e.target.value }))}
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Optional SVG markup or GeoJSON FeatureCollection"
                  value={uploadForm.rawContent}
                  onChange={(e) => setUploadForm((p) => ({ ...p, rawContent: e.target.value }))}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Save Indoor Floor Plan
                </button>
              </form>
            )}

            {activePlan && (
              <svg viewBox="0 0 600 320" className="campus-svg" role="img" aria-label={`Indoor floor plan ${activePlan.building}`}>
                <rect x="8" y="8" width="584" height="304" rx="12" fill="none" stroke="#94a3b8" strokeWidth="2" />
                {(activePlan.rooms || []).map((room) => {
                  const isSel = selectedRoom?.roomCode === room.roomCode;
                  const rSensors = sensors.filter(
                    (s) => s.roomCode?.toLowerCase() === room.roomCode.toLowerCase()
                  );
                  const hasAlert = rSensors.some((s) => s.status === "Alert");
                  return (
                    <g
                      key={room.roomCode}
                      className={`floorplan-room ${isSel ? "is-selected" : ""} ${hasAlert ? "is-alert" : ""}`}
                      onClick={() => setSelectedRoom(room)}
                      role="button"
                      tabIndex={0}
                    >
                      <rect x={room.x} y={room.y} width={room.w} height={room.h} rx="10" />
                      <text x={room.x + 12} y={room.y + 28} className="zone-title">
                        {room.roomCode}
                      </text>
                      <text x={room.x + 12} y={room.y + 48} className="zone-sub">
                        {room.label}
                      </text>
                      {showSensorOverlay && rSensors.length > 0 && (
                        <text x={room.x + 12} y={room.y + 72} fontSize="11" fill={hasAlert ? "#dc2626" : "#059669"} fontWeight="600">
                          IoT: {rSensors[0].lastValue ?? "—"} {rSensors[0].unit} ({rSensors[0].status})
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        )}
      </div>

      {/* SIDEBAR: ROOM DETAILS + QR REPORT HERE OR ZONE DETAILS + LIVE SENSORS */}
      <aside className="map-sidebar-card">
        {mapMode === "indoor" && selectedRoom && activePlan ? (
          <>
            <h3>{selectedRoom.roomCode} — {selectedRoom.label}</h3>
            <p className="cell-sub">{activePlan.building} · {activePlan.floorLabel}</p>
            <div className="analytics-actions-inline" style={{ margin: "0.6rem 0" }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  onReportAtRoom?.({
                    location: `${activePlan.building} · Room ${selectedRoom.roomCode}`,
                    category: selectedRoom.category || "Classroom",
                    campus_zone: activePlan.campusZone,
                  });
                }}
              >
                QR Scan: Report Here
              </button>
            </div>
            {roomSensors.length > 0 && (
              <div className="sensor-overlay-list">
                <strong>Room IoT Sensors</strong>
                {roomSensors.map((s) => (
                  <div key={s.deviceId} className="sensor-pill">
                    <span>{s.name}</span>
                    <strong>{s.lastValue ?? "—"} {s.unit} ({s.status})</strong>
                  </div>
                ))}
              </div>
            )}
            <div className="map-tickets-list" style={{ marginTop: "0.75rem" }}>
              <strong>Room Tickets ({roomTickets.length})</strong>
              {roomTickets.map((t) => (
                <button key={t.complaint_id} type="button" className="map-ticket-item" onClick={() => onViewDetails?.(t)}>
                  <strong>{t.complaint_id}</strong> · {t.status}
                  <p className="kanban-card-desc">{t.description}</p>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3>{selectedZone}</h3>
            <div className="map-zone-kpis">
              <div className="map-kpi-pill"><strong>{selectedData.open}</strong><span>Open</span></div>
              <div className="map-kpi-pill"><strong>{selectedData.high}</strong><span>High</span></div>
              <div className="map-kpi-pill"><strong>{selectedData.total}</strong><span>Total</span></div>
            </div>

            {showSensorOverlay && zoneSensors.length > 0 && (
              <div className="sensor-overlay-list" style={{ marginBottom: "0.75rem" }}>
                <strong>Live IoT Sensors ({zoneSensors.length})</strong>
                {zoneSensors.map((s) => (
                  <div key={s.deviceId} className={`sensor-pill ${s.status === "Alert" ? "is-alert" : ""}`}>
                    <span>{s.name}</span>
                    <strong>{s.lastValue ?? "—"} {s.unit}</strong>
                  </div>
                ))}
              </div>
            )}

            <div className="map-tickets-list">
              {selectedData.tickets.length === 0 ? (
                <p className="cell-sub">No complaints reported in this zone.</p>
              ) : (
                selectedData.tickets.map((t) => (
                  <button key={t.complaint_id} type="button" className="map-ticket-item" onClick={() => onViewDetails(t)}>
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
          </>
        )}
      </aside>
    </section>
  );
}
