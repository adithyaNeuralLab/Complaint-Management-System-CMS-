import { useCallback, useEffect, useState } from "react";
import { campusServicesApi, uploadsApi } from "../services/apiClient.js";

export function CampusServicesHubView({
  currentUser,
  accessToken,
  demoMode,
  onToast,
  t = (_k, fb) => fb,
}) {
  const [subTab, setSubTab] = useState("hostel");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null);

  // Hostel state
  const [rooms, setRooms] = useState([]);
  const [roomChanges, setRoomChanges] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [leavePasses, setLeavePasses] = useState([]);
  const [roomChangeForm, setRoomChangeForm] = useState({
    currentRoom: "HB-204",
    requestedRoom: "HB-208",
    reason: "",
  });
  const [leavePassForm, setLeavePassForm] = useState({
    block: "Hostel Block B",
    roomCode: "HB-204",
    passType: "Night-Out",
    fromDate: "2026-12-26",
    toDate: "2026-12-27",
    destination: "",
    reason: "",
    parentEmail: "parent@campus.edu",
    parentPhone: "+91-98450-10001",
  });
  const [visitorForm, setVisitorForm] = useState({
    block: "Hostel Block B",
    roomCode: "HB-204",
    studentName: "Aarav Sharma",
    visitorName: "",
    relation: "Parent",
    idProofType: "Aadhaar",
  });

  // Mess state
  const [messMenu, setMessMenu] = useState([]);
  const [messTrends, setMessTrends] = useState([]);
  const [messInspections, setMessInspections] = useState([]);
  const [ratingForm, setRatingForm] = useState({
    vendorName: "Annapurna South Mess",
    mealType: "Lunch",
    tasteRating: 4,
    hygieneRating: 5,
    portionRating: 4,
    comment: "",
  });

  // Transport state
  const [routes, setRoutes] = useState([]);
  const [delayForm, setDelayForm] = useState({
    routeCode: "R-01",
    delayMinutes: 15,
    stopName: "Hebbal Flyover",
    note: "",
  });
  const [incidentForm, setIncidentForm] = useState({
    routeCode: "R-01",
    stopName: "Hebbal Flyover",
    description: "",
    priority: "High",
  });

  // Lost & Found state
  const [lostFoundItems, setLostFoundItems] = useState([]);
  const [aiMatchesByItem, setAiMatchesByItem] = useState({});
  const [lfForm, setLfForm] = useState({
    type: "Lost",
    title: "",
    description: "",
    category: "Bag / Backpack",
    location: "Central Library",
    photoUrl: "",
  });

  // Statutory Cell state
  const [statutoryCases, setStatutoryCases] = useState([]);
  const [complianceReport, setComplianceReport] = useState(null);
  const [statutoryForm, setStatutoryForm] = useState({
    cellType: "Anti-Ragging",
    incidentDate: "2026-12-23",
    location: "Hostel Block B",
    respondentDescription: "",
    summary: "",
  });

  const isWarden =
    demoMode || ["Warden", "Administrator", "Super Administrator"].includes(currentUser?.role);
  const canManageMessOrTransport =
    demoMode ||
    ["Warden", "Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
      currentUser?.role
    );
  const isStatutoryMember =
    demoMode || ["Statutory Committee", "Super Administrator"].includes(currentUser?.role);

  const loadHostel = useCallback(async () => {
    if (demoMode) {
      setRooms([
        {
          roomCode: "HB-204",
          block: "Hostel Block B",
          floor: 2,
          capacity: 2,
          occupiedCount: 2,
          status: "Occupied",
          wardenName: "Dr. Meenakshi Iyer",
          amenities: ["Wi-Fi", "Geyser"],
          linkedComplaintIds: ["C001"],
        },
        {
          roomCode: "HB-208",
          block: "Hostel Block B",
          floor: 2,
          capacity: 2,
          occupiedCount: 1,
          status: "Available",
          wardenName: "Dr. Meenakshi Iyer",
          amenities: ["Wi-Fi", "Balcony"],
          linkedComplaintIds: [],
        },
      ]);
      return;
    }
    try {
      const rData = await campusServicesApi.listRooms(accessToken);
      setRooms(rData.rooms || []);
      if (accessToken) {
        const [rc, vis, lp] = await Promise.all([
          campusServicesApi.listRoomChanges(accessToken).catch(() => ({ requests: [] })),
          campusServicesApi.listVisitors(accessToken).catch(() => ({ visitors: [] })),
          campusServicesApi.listLeavePasses(accessToken).catch(() => ({ passes: [] })),
        ]);
        setRoomChanges(rc.requests || []);
        setVisitors(vis.visitors || []);
        setLeavePasses(lp.passes || []);
      }
    } catch {
      // ignore
    }
  }, [accessToken, demoMode]);

  const loadMess = useCallback(async () => {
    if (demoMode) {
      setMessMenu([
        { menuKey: "m1", vendorName: "Annapurna South Mess", dayOfWeek: "Mon", mealType: "Breakfast", items: ["Idli", "Vada", "Sambar"], caloriesEstimate: 540 },
      ]);
      setMessTrends([
        { vendorName: "Annapurna South Mess", avgTaste: 4.4, avgHygiene: 4.8, latestInspectionScorePct: 80, latestInspectionStatus: "Pass", linkedCanteenComplaints: 1 },
      ]);
      return;
    }
    try {
      const [m, tr, insp] = await Promise.all([
        campusServicesApi.listMessMenu(),
        campusServicesApi.getMessTrends(),
        campusServicesApi.listMessInspections(),
      ]);
      setMessMenu(m.menu || []);
      setMessTrends(tr.vendors || []);
      setMessInspections(insp.inspections || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadTransport = useCallback(async () => {
    if (demoMode) {
      setRoutes([
        { routeCode: "R-01", name: "Majestic – Campus Express", vehicleNumber: "KA-01-F-4412", driverName: "Ramesh Gowda", stops: ["Majestic", "Hebbal", "Campus"], status: "On Time", currentDelayMinutes: 0 },
      ]);
      return;
    }
    try {
      const data = await campusServicesApi.listBusRoutes();
      setRoutes(data.routes || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadLostFound = useCallback(async () => {
    if (demoMode) {
      setLostFoundItems([
        { itemId: "LF-001", type: "Lost", title: "Navy Blue Laptop Backpack", category: "Bag / Backpack", location: "Central Library", status: "Open", visualTags: ["backpack", "laptop"], colorTags: ["navy", "blue"] },
      ]);
      return;
    }
    try {
      const data = await campusServicesApi.listLostFound();
      setLostFoundItems(data.items || []);
    } catch {
      // ignore
    }
  }, [demoMode]);

  const loadStatutory = useCallback(async () => {
    if (demoMode || !accessToken) return;
    try {
      const data = await campusServicesApi.listStatutoryCases(accessToken);
      setStatutoryCases(data.cases || []);
    } catch {
      // ignore
    }
  }, [accessToken, demoMode]);

  useEffect(() => {
    if (subTab === "hostel") loadHostel();
    if (subTab === "mess") loadMess();
    if (subTab === "transport") loadTransport();
    if (subTab === "lostfound") loadLostFound();
    if (subTab === "statutory") loadStatutory();
  }, [subTab, loadHostel, loadMess, loadTransport, loadLostFound, loadStatutory]);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    if (demoMode) {
      setSearchResults({
        query: searchQuery,
        total: 1,
        results: [{ module: "Hostel", id: "HB-204", title: "Hostel Block B · Room HB-204", subtitle: "Demo search match", status: "Occupied" }],
      });
      return;
    }
    try {
      const data = await campusServicesApi.search(accessToken, searchQuery.trim());
      setSearchResults(data);
    } catch (err) {
      onToast?.(err.message || "Search failed", "error");
    }
  };

  const handleRoomMaintenance = async (roomCode) => {
    if (demoMode || !accessToken) {
      onToast?.(`Logged linked maintenance complaint for Room ${roomCode} (Demo).`);
      return;
    }
    try {
      const res = await campusServicesApi.logRoomMaintenance(accessToken, roomCode, {
        description: `Maintenance inspection requested for room ${roomCode}`,
        priority: "Medium",
      });
      onToast?.(`Created linked maintenance ticket ${res.complaint.complaint_id} for ${roomCode}.`);
      await loadHostel();
    } catch (err) {
      onToast?.(err.message || "Failed to log maintenance", "error");
    }
  };

  const handleRequestRoomChange = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Submitted room-change request (Demo).");
      return;
    }
    try {
      await campusServicesApi.requestRoomChange(accessToken, roomChangeForm);
      setRoomChangeForm((p) => ({ ...p, reason: "" }));
      await loadHostel();
      onToast?.("Room-change request submitted.");
    } catch (err) {
      onToast?.(err.message || "Room-change request failed", "error");
    }
  };

  const handleRequestLeavePass = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Submitted Night-Out/Leave pass and notified parent (Demo).");
      return;
    }
    try {
      await campusServicesApi.requestLeavePass(accessToken, leavePassForm);
      setLeavePassForm((p) => ({ ...p, destination: "", reason: "" }));
      await loadHostel();
      onToast?.("Leave pass submitted — parent notification dispatched.");
    } catch (err) {
      onToast?.(err.message || "Leave pass request failed", "error");
    }
  };

  const handleLogVisitor = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Logged hostel visitor check-in (Demo).");
      return;
    }
    try {
      await campusServicesApi.logVisitor(accessToken, visitorForm);
      setVisitorForm((p) => ({ ...p, visitorName: "" }));
      await loadHostel();
      onToast?.("Visitor check-in recorded.");
    } catch (err) {
      onToast?.(err.message || "Visitor log failed", "error");
    }
  };

  const handleSubmitMessRating = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Submitted meal quality rating (Demo).");
      return;
    }
    try {
      await campusServicesApi.submitMessRating(accessToken, ratingForm);
      setRatingForm((p) => ({ ...p, comment: "" }));
      await loadMess();
      onToast?.("Meal quality rating saved.");
    } catch (err) {
      onToast?.(err.message || "Rating failed", "error");
    }
  };

  const handleSubmitQuickInspection = async (vendorName) => {
    if (demoMode || !accessToken) {
      onToast?.(`Recorded hygiene inspection for ${vendorName} (Demo).`);
      return;
    }
    try {
      await campusServicesApi.submitMessInspection(accessToken, {
        vendorName,
        checklistItems: [
          { item: "FSSAI license displayed", passed: true, note: "" },
          { item: "RO drinking water TDS < 150 ppm", passed: true, note: "" },
          { item: "Kitchen staff hairnets & gloves", passed: true, note: "" },
          { item: "Cold storage temperature <= 4°C", passed: true, note: "" },
        ],
        correctiveAction: "Routine weekly audit passed.",
      });
      await loadMess();
      onToast?.(`Hygiene checklist recorded for ${vendorName}.`);
    } catch (err) {
      onToast?.(err.message || "Inspection failed", "error");
    }
  };

  const handleReportDelay = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.(`Reported ${delayForm.delayMinutes} min delay on ${delayForm.routeCode} (Demo).`);
      return;
    }
    try {
      await campusServicesApi.reportBusDelay(accessToken, delayForm.routeCode, {
        delayMinutes: Number(delayForm.delayMinutes),
        stopName: delayForm.stopName,
        note: delayForm.note,
      });
      setDelayForm((p) => ({ ...p, note: "" }));
      await loadTransport();
      onToast?.(`Live delay broadcast for Route ${delayForm.routeCode}.`);
    } catch (err) {
      onToast?.(err.message || "Delay report failed", "error");
    }
  };

  const handleReportBusIncident = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Logged transport incident complaint (Demo).");
      return;
    }
    try {
      const res = await campusServicesApi.reportBusIncident(accessToken, incidentForm.routeCode, {
        stopName: incidentForm.stopName,
        description: incidentForm.description,
        priority: incidentForm.priority,
      });
      setIncidentForm((p) => ({ ...p, description: "" }));
      await loadTransport();
      onToast?.(`Created linked transport incident ${res.complaint.complaint_id}.`);
    } catch (err) {
      onToast?.(err.message || "Incident report failed", "error");
    }
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || demoMode) return;
    try {
      const uploaded = await uploadsApi.uploadFile(accessToken, file);
      setLfForm((p) => ({ ...p, photoUrl: uploaded.url || "" }));
      onToast?.("Uploaded item photo.");
    } catch (err) {
      onToast?.(err.message || "Photo upload failed", "error");
    }
  };

  const handleCreateLostFound = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Posted Lost & Found entry (Demo).");
      return;
    }
    try {
      const res = await campusServicesApi.createLostFound(accessToken, lfForm);
      setLfForm((p) => ({ ...p, title: "", description: "", photoUrl: "" }));
      if (res.aiMatches?.length) {
        setAiMatchesByItem((prev) => ({ ...prev, [res.item.itemId]: res.aiMatches }));
      }
      await loadLostFound();
      onToast?.(`Posted ${res.item.type} item (${res.aiMatches?.length || 0} AI match suggestion(s)).`);
    } catch (err) {
      onToast?.(err.message || "Failed to post item", "error");
    }
  };

  const handleFindAiMatches = async (itemId) => {
    if (demoMode) {
      setAiMatchesByItem((prev) => ({
        ...prev,
        [itemId]: [{ item: { itemId: "LF-002", title: "Blue Laptop Bag Found in Library" }, confidencePct: 86, matchedFeatures: ["category:Bag / Backpack", "color:blue"] }],
      }));
      return;
    }
    try {
      const data = await campusServicesApi.getLostFoundMatches(itemId);
      setAiMatchesByItem((prev) => ({ ...prev, [itemId]: data.matches || [] }));
    } catch (err) {
      onToast?.(err.message || "AI matching failed", "error");
    }
  };

  const handleFileStatutoryCase = async (e) => {
    e.preventDefault();
    if (demoMode || !accessToken) {
      onToast?.("Filed confidential statutory cell case (Demo).");
      return;
    }
    try {
      await campusServicesApi.fileStatutoryCase(accessToken, statutoryForm);
      setStatutoryForm((p) => ({ ...p, summary: "", respondentDescription: "" }));
      await loadStatutory();
      onToast?.("Confidential statutory case filed with AES-256-GCM encryption & mandatory timelines.");
    } catch (err) {
      onToast?.(err.message || "Failed to file statutory case", "error");
    }
  };

  const handleLoadComplianceReport = async () => {
    if (demoMode || !accessToken) {
      setComplianceReport({
        totals: { totalCases: 2, openCases: 1, closedOrActioned: 1, overallTimelineCompliancePct: 100 },
        byCell: [{ cellType: "Anti-Ragging", totalCases: 1, timelineCompliancePct: 100 }],
      });
      return;
    }
    try {
      const rep = await campusServicesApi.getStatutoryComplianceReport(accessToken);
      setComplianceReport(rep);
    } catch (err) {
      onToast?.(err.message || "Restricted to Statutory Committee", "error");
    }
  };

  return (
    <section className="campus-services-wrap" aria-label="Unified Campus Services Hub">
      {/* UNIFIED CROSS-MODULE SEARCH */}
      <article className="panel-card">
        <h3>{t("services.searchHeading", "Unified Campus Services Search")}</h3>
        <form className="nl-query-form" onSubmit={handleSearch}>
          <input
            type="text"
            aria-label="Search across Hostel, Mess, Transport, Lost & Found, and Statutory Cells"
            placeholder="Search rooms (HB-204), mess menus (Idli), bus routes (R-01), lost items (Backpack)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button type="submit" className="btn btn-sm btn-primary">
            Search All Modules
          </button>
        </form>
        {searchResults && (
          <div className="saved-reports-list" style={{ marginTop: "0.7rem" }}>
            <span className="muted-caption">
              Found {searchResults.total} result(s) for &ldquo;{searchResults.query}&rdquo;
            </span>
            {(searchResults.results || []).map((hit) => (
              <div key={`${hit.module}-${hit.id}`} className="saved-report-item">
                <div>
                  <span className="badge-recognition">{hit.module}</span>{" "}
                  <strong>{hit.title}</strong>
                  <div className="muted-caption">{hit.subtitle}</div>
                </div>
                <span className="badge-recognition">{hit.status}</span>
              </div>
            ))}
          </div>
        )}
      </article>

      {/* MODULE SUB-TABS */}
      <div className="analytics-subtabs" role="tablist" aria-label="Campus Service Modules">
        {[
          ["hostel", t("services.hostelTab", "Hostel & Passes")],
          ["mess", t("services.messTab", "Mess & Hygiene")],
          ["transport", t("services.transportTab", "Transport & Shuttles")],
          ["lostfound", t("services.lostFoundTab", "Lost & Found AI")],
          ["statutory", t("services.statutoryTab", "Anti-Ragging / ICC / SC-ST")],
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

      {/* 1. HOSTEL MODULE */}
      {subTab === "hostel" && (
        <div className="analytics-section">
          <article className="panel-card">
            <h3>Hostel Room &amp; Block Registry</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Room</th>
                    <th>Block</th>
                    <th>Occupancy</th>
                    <th>Status</th>
                    <th>Warden</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.roomCode}>
                      <td><strong>{r.roomCode}</strong></td>
                      <td>{r.block}</td>
                      <td>{r.occupiedCount}/{r.capacity}</td>
                      <td><span className="badge-recognition">{r.status}</span></td>
                      <td>{r.wardenName}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => handleRoomMaintenance(r.roomCode)}
                        >
                          Log Maintenance
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>Night-Out / Leave Pass (With Parent Notification)</h3>
              <form className="report-builder-form" onSubmit={handleRequestLeavePass}>
                <div className="form-row-2">
                  <label>
                    Pass Type
                    <select
                      value={leavePassForm.passType}
                      onChange={(e) => setLeavePassForm((p) => ({ ...p, passType: e.target.value }))}
                    >
                      <option value="Night-Out">Night-Out</option>
                      <option value="Home Leave">Home Leave</option>
                      <option value="Medical">Medical</option>
                    </select>
                  </label>
                  <label>
                    Parent Email
                    <input
                      type="email"
                      required
                      value={leavePassForm.parentEmail}
                      onChange={(e) => setLeavePassForm((p) => ({ ...p, parentEmail: e.target.value }))}
                    />
                  </label>
                </div>
                <label>
                  Destination
                  <input
                    type="text"
                    required
                    value={leavePassForm.destination}
                    onChange={(e) => setLeavePassForm((p) => ({ ...p, destination: e.target.value }))}
                    placeholder="e.g., Family Residence, Indiranagar"
                  />
                </label>
                <label>
                  Reason
                  <input
                    type="text"
                    required
                    value={leavePassForm.reason}
                    onChange={(e) => setLeavePassForm((p) => ({ ...p, reason: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-primary">
                  Request Leave Pass &amp; Notify Parent
                </button>
              </form>

              <div className="saved-reports-list" style={{ marginTop: "0.7rem" }}>
                {leavePasses.map((lp) => (
                  <div key={lp.passId} className="saved-report-item">
                    <div>
                      <strong>{lp.passId}</strong> · {lp.studentName} ({lp.passType}) ·{" "}
                      <span className="badge-recognition">{lp.status}</span>
                      <div className="muted-caption">{lp.destination} · Parent notified: {lp.parentEmail}</div>
                    </div>
                    {isWarden && lp.status === "Pending" && (
                      <div className="analytics-actions-inline">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={async () => {
                            await campusServicesApi.reviewLeavePass(accessToken, lp.passId, "Approved");
                            await loadHostel();
                          }}
                        >
                          Approve Pass
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </article>

            <article className="panel-card">
              <h3>Room-Change Requests &amp; Visitor Log</h3>
              <form className="report-builder-form" onSubmit={handleRequestRoomChange}>
                <div className="form-row-2">
                  <label>
                    Current Room
                    <input
                      type="text"
                      value={roomChangeForm.currentRoom}
                      onChange={(e) => setRoomChangeForm((p) => ({ ...p, currentRoom: e.target.value }))}
                    />
                  </label>
                  <label>
                    Requested Room
                    <input
                      type="text"
                      value={roomChangeForm.requestedRoom}
                      onChange={(e) => setRoomChangeForm((p) => ({ ...p, requestedRoom: e.target.value }))}
                    />
                  </label>
                </div>
                <label>
                  Reason
                  <input
                    type="text"
                    required
                    value={roomChangeForm.reason}
                    onChange={(e) => setRoomChangeForm((p) => ({ ...p, reason: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-ghost">
                  Submit Room-Change Request
                </button>
              </form>

              {isWarden && (
                <form className="report-builder-form" style={{ marginTop: "0.9rem" }} onSubmit={handleLogVisitor}>
                  <strong>Warden Visitor Check-In</strong>
                  <div className="form-row-2">
                    <input
                      type="text"
                      required
                      placeholder="Visitor Name"
                      value={visitorForm.visitorName}
                      onChange={(e) => setVisitorForm((p) => ({ ...p, visitorName: e.target.value }))}
                    />
                    <input
                      type="text"
                      required
                      placeholder="Relation"
                      value={visitorForm.relation}
                      onChange={(e) => setVisitorForm((p) => ({ ...p, relation: e.target.value }))}
                    />
                  </div>
                  <button type="submit" className="btn btn-sm btn-primary">
                    Log Visitor Entry
                  </button>
                </form>
              )}

              {roomChanges.length > 0 && (
                <div className="saved-reports-list" style={{ marginTop: "0.7rem" }}>
                  {roomChanges.map((rc) => (
                    <div key={rc.requestId} className="saved-report-item">
                      <span>{rc.studentName}: {rc.currentRoom} → {rc.requestedRoom} ({rc.status})</span>
                      {isWarden && rc.status === "Pending" && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={async () => {
                            await campusServicesApi.reviewRoomChange(accessToken, rc.requestId, "Approved");
                            await loadHostel();
                          }}
                        >
                          Approve
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {visitors.length > 0 && (
                <div className="saved-reports-list" style={{ marginTop: "0.7rem" }}>
                  {visitors.slice(0, 5).map((v) => (
                    <div key={v.visitId} className="saved-report-item">
                      <span>{v.visitorName} ({v.relation}) → Room {v.roomCode}</span>
                      {isWarden && !v.checkOutAt && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={async () => {
                            await campusServicesApi.checkoutVisitor(accessToken, v.visitId);
                            await loadHostel();
                          }}
                        >
                          Check Out
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </article>
          </div>
        </div>
      )}

      {/* 2. MESS / CANTEEN MODULE */}
      {subTab === "mess" && (
        <div className="analytics-section">
          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>Weekly Mess Menu</h3>
              <div className="saved-reports-list">
                {messMenu.map((m) => (
                  <div key={m.menuKey} className="saved-report-item">
                    <div>
                      <strong>{m.vendorName}</strong> · {m.dayOfWeek} {m.mealType}
                      <div className="muted-caption">{(m.items || []).join(", ")} ({m.caloriesEstimate} kcal)</div>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="panel-card">
              <h3>Rate Today&apos;s Meal</h3>
              <form className="report-builder-form" onSubmit={handleSubmitMessRating}>
                <div className="form-row-2">
                  <label>
                    Vendor
                    <input
                      type="text"
                      value={ratingForm.vendorName}
                      onChange={(e) => setRatingForm((p) => ({ ...p, vendorName: e.target.value }))}
                    />
                  </label>
                  <label>
                    Meal
                    <select
                      value={ratingForm.mealType}
                      onChange={(e) => setRatingForm((p) => ({ ...p, mealType: e.target.value }))}
                    >
                      <option value="Breakfast">Breakfast</option>
                      <option value="Lunch">Lunch</option>
                      <option value="Snacks">Snacks</option>
                      <option value="Dinner">Dinner</option>
                    </select>
                  </label>
                </div>
                <div className="form-row-2">
                  <label>
                    Taste (1-5)
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={ratingForm.tasteRating}
                      onChange={(e) => setRatingForm((p) => ({ ...p, tasteRating: Number(e.target.value) }))}
                    />
                  </label>
                  <label>
                    Hygiene (1-5)
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={ratingForm.hygieneRating}
                      onChange={(e) => setRatingForm((p) => ({ ...p, hygieneRating: Number(e.target.value) }))}
                    />
                  </label>
                </div>
                <label>
                  Comment
                  <input
                    type="text"
                    value={ratingForm.comment}
                    onChange={(e) => setRatingForm((p) => ({ ...p, comment: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-primary">
                  Submit Meal Rating
                </button>
              </form>
            </article>
          </div>

          <article className="panel-card">
            <h3>Vendor Quality, Hygiene Inspections &amp; Complaint Trends</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Mess Vendor</th>
                    <th>Avg Taste</th>
                    <th>Avg Hygiene</th>
                    <th>Latest Inspection</th>
                    <th>Linked Complaints</th>
                    {canManageMessOrTransport && <th>Inspect</th>}
                  </tr>
                </thead>
                <tbody>
                  {messTrends.map((v) => (
                    <tr key={v.vendorName}>
                      <td><strong>{v.vendorName}</strong></td>
                      <td>{v.avgTaste ?? "—"}</td>
                      <td>{v.avgHygiene ?? "—"}</td>
                      <td>{v.latestInspectionScorePct ?? "—"}% ({v.latestInspectionStatus})</td>
                      <td>{v.linkedCanteenComplaints}</td>
                      {canManageMessOrTransport && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => handleSubmitQuickInspection(v.vendorName)}
                          >
                            Log Hygiene Check
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {messInspections.length > 0 && (
              <p className="muted-caption" style={{ marginTop: "0.5rem" }}>
                Latest inspection: {messInspections[0].vendorName} ({messInspections[0].scorePct}% — {messInspections[0].status})
              </p>
            )}
          </article>
        </div>
      )}

      {/* 3. TRANSPORT MODULE */}
      {subTab === "transport" && (
        <div className="analytics-section">
          <article className="panel-card">
            <h3>Campus Shuttle Routes &amp; Live Status</h3>
            <div className="saved-reports-list">
              {routes.map((rt) => (
                <div key={rt.routeCode} className="saved-report-item">
                  <div>
                    <strong>{rt.routeCode} · {rt.name}</strong> ({rt.vehicleNumber})
                    <div className="muted-caption">
                      Driver: {rt.driverName} · Stops: {(rt.stops || []).join(" → ")}
                    </div>
                  </div>
                  <span className="badge-recognition">
                    {rt.currentDelayMinutes > 0 ? `Delayed ${rt.currentDelayMinutes} min` : rt.status}
                  </span>
                </div>
              ))}
            </div>
          </article>

          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>Report Live Bus Delay</h3>
              <form className="report-builder-form" onSubmit={handleReportDelay}>
                <div className="form-row-2">
                  <label>
                    Route Code
                    <input
                      type="text"
                      value={delayForm.routeCode}
                      onChange={(e) => setDelayForm((p) => ({ ...p, routeCode: e.target.value }))}
                    />
                  </label>
                  <label>
                    Delay (Minutes)
                    <input
                      type="number"
                      min={1}
                      max={240}
                      value={delayForm.delayMinutes}
                      onChange={(e) => setDelayForm((p) => ({ ...p, delayMinutes: Number(e.target.value) }))}
                    />
                  </label>
                </div>
                <label>
                  Boarding Stop
                  <input
                    type="text"
                    required
                    value={delayForm.stopName}
                    onChange={(e) => setDelayForm((p) => ({ ...p, stopName: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-primary">
                  Broadcast Live Delay
                </button>
              </form>
            </article>

            <article className="panel-card">
              <h3>Report Route / Vehicle Incident</h3>
              <form className="report-builder-form" onSubmit={handleReportBusIncident}>
                <div className="form-row-2">
                  <label>
                    Route Code
                    <input
                      type="text"
                      value={incidentForm.routeCode}
                      onChange={(e) => setIncidentForm((p) => ({ ...p, routeCode: e.target.value }))}
                    />
                  </label>
                  <label>
                    Stop
                    <input
                      type="text"
                      required
                      value={incidentForm.stopName}
                      onChange={(e) => setIncidentForm((p) => ({ ...p, stopName: e.target.value }))}
                    />
                  </label>
                </div>
                <label>
                  Incident Details
                  <input
                    type="text"
                    required
                    value={incidentForm.description}
                    onChange={(e) => setIncidentForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="e.g., Bus AC malfunction or rash driving"
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-danger">
                  File Linked Transport Incident
                </button>
              </form>
            </article>
          </div>
        </div>
      )}

      {/* 4. LOST & FOUND BOARD */}
      {subTab === "lostfound" && (
        <div className="analytics-section">
          <article className="panel-card">
            <h3>Post Lost or Found Item (With Photo &amp; AI Visual Matching)</h3>
            <form className="report-builder-form" onSubmit={handleCreateLostFound}>
              <div className="form-row-2">
                <label>
                  Type
                  <select
                    value={lfForm.type}
                    onChange={(e) => setLfForm((p) => ({ ...p, type: e.target.value }))}
                  >
                    <option value="Lost">Lost</option>
                    <option value="Found">Found</option>
                  </select>
                </label>
                <label>
                  Category
                  <input
                    type="text"
                    value={lfForm.category}
                    onChange={(e) => setLfForm((p) => ({ ...p, category: e.target.value }))}
                  />
                </label>
              </div>
              <div className="form-row-2">
                <label>
                  Item Title
                  <input
                    type="text"
                    required
                    value={lfForm.title}
                    onChange={(e) => setLfForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g., Blue Dell Laptop Backpack"
                  />
                </label>
                <label>
                  Location
                  <input
                    type="text"
                    required
                    value={lfForm.location}
                    onChange={(e) => setLfForm((p) => ({ ...p, location: e.target.value }))}
                  />
                </label>
              </div>
              <label>
                Description (include colors &amp; visual features for AI matching)
                <input
                  type="text"
                  required
                  value={lfForm.description}
                  onChange={(e) => setLfForm((p) => ({ ...p, description: e.target.value }))}
                />
              </label>
              <label>
                Upload Photo (Optional)
                <input type="file" accept="image/*" onChange={handlePhotoUpload} />
              </label>
              <button type="submit" className="btn btn-sm btn-primary">
                Post Item &amp; Run AI Match
              </button>
            </form>
          </article>

          <article className="panel-card">
            <h3>Lost &amp; Found Board ({lostFoundItems.length} Items)</h3>
            <div className="saved-reports-list">
              {lostFoundItems.map((item) => (
                <div key={item.itemId} className="saved-report-item">
                  <div>
                    <span className="badge-recognition">{item.type}</span>{" "}
                    <strong>{item.title}</strong> · {item.location} ·{" "}
                    <span className="badge-recognition">{item.status}</span>
                    <div className="muted-caption">{item.description}</div>
                    {(aiMatchesByItem[item.itemId] || []).map((m) => (
                      <div key={m.item.itemId} className="ai-match-chip">
                        AI Match ({m.confidencePct}%): <strong>{m.item.title}</strong> ({m.matchedFeatures.join(", ")})
                      </div>
                    ))}
                  </div>
                  <div className="analytics-actions-inline">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => handleFindAiMatches(item.itemId)}
                    >
                      AI Matches
                    </button>
                    {item.status === "Open" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          if (demoMode) {
                            onToast?.("Submitted ownership claim (Demo).");
                            return;
                          }
                          await campusServicesApi.claimLostFound(
                            accessToken,
                            item.itemId,
                            "Ownership proof verified with student ID and unique contents"
                          );
                          await loadLostFound();
                        }}
                      >
                        Claim Item
                      </button>
                    )}
                    {canManageMessOrTransport && item.status === "Claim Pending" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          await campusServicesApi.verifyLostFoundClaim(accessToken, item.itemId, "Approve");
                          await loadLostFound();
                        }}
                      >
                        Verify &amp; Return
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </article>
        </div>
      )}

      {/* 5. ANTI-RAGGING / ICC / SC-ST STATUTORY CELL WORKFLOW */}
      {subTab === "statutory" && (
        <div className="analytics-section">
          <div className="statutory-banner">
            <strong>Strict Statutory Confidentiality Notice:</strong> Anti-Ragging (UGC), Internal Complaints Committee (POSH Act 2013), and SC/ST Cell cases are AES-256-GCM encrypted at rest and strictly restricted to the dedicated <code>Statutory Committee</code>, <code>Super Administrator</code>, and the complainant.
          </div>

          <div className="analytics-chart-grid">
            <article className="panel-card">
              <h3>File Confidential Statutory Cell Case</h3>
              <form className="report-builder-form" onSubmit={handleFileStatutoryCase}>
                <div className="form-row-2">
                  <label>
                    Statutory Cell
                    <select
                      value={statutoryForm.cellType}
                      onChange={(e) => setStatutoryForm((p) => ({ ...p, cellType: e.target.value }))}
                    >
                      <option value="Anti-Ragging">Anti-Ragging Cell (UGC 24h / 7d / 15d)</option>
                      <option value="ICC">Internal Complaints Committee — ICC (POSH 7d / 60d / 90d)</option>
                      <option value="SC-ST">SC/ST Equity Cell (3d / 15d / 30d)</option>
                    </select>
                  </label>
                  <label>
                    Incident Date
                    <input
                      type="date"
                      required
                      value={statutoryForm.incidentDate}
                      onChange={(e) => setStatutoryForm((p) => ({ ...p, incidentDate: e.target.value }))}
                    />
                  </label>
                </div>
                <label>
                  Location
                  <input
                    type="text"
                    required
                    value={statutoryForm.location}
                    onChange={(e) => setStatutoryForm((p) => ({ ...p, location: e.target.value }))}
                  />
                </label>
                <label>
                  Confidential Incident Summary (Encrypted at rest)
                  <textarea
                    rows={3}
                    required
                    value={statutoryForm.summary}
                    onChange={(e) => setStatutoryForm((p) => ({ ...p, summary: e.target.value }))}
                  />
                </label>
                <button type="submit" className="btn btn-sm btn-danger">
                  File Confidential Case
                </button>
              </form>
            </article>

            <article className="panel-card">
              <div className="analytics-toolbar">
                <h3>Authorized Cases &amp; Evidence Vault ({statutoryCases.length})</h3>
                {isStatutoryMember && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleLoadComplianceReport}
                  >
                    Periodic Compliance Report
                  </button>
                )}
              </div>

              <div className="saved-reports-list" style={{ marginTop: "0.65rem" }}>
                {statutoryCases.map((sc) => (
                  <div key={sc.caseId} className="saved-report-item">
                    <div>
                      <span className="badge-recognition">{sc.cellType}</span>{" "}
                      <strong>{sc.caseId}</strong> · {sc.status}
                      <div className="muted-caption">
                        Final Mandate Due: {String(sc.mandatoryDeadlines?.finalActionDueAt || "").slice(0, 10)} · Evidence Vault: {(sc.evidenceVault || []).length} item(s)
                      </div>
                    </div>
                  </div>
                ))}
                {statutoryCases.length === 0 && (
                  <p className="muted-caption">No statutory cases visible for your role.</p>
                )}
              </div>

              {complianceReport && (
                <div className="integrity-banner is-valid" style={{ marginTop: "0.75rem" }}>
                  <strong>Periodic Compliance Summary (PII-Free):</strong> Total Cases:{" "}
                  {complianceReport.totals.totalCases} · Timeline Compliance:{" "}
                  {complianceReport.totals.overallTimelineCompliancePct}%
                </div>
              )}
            </article>
          </div>
        </div>
      )}
    </section>
  );
}
