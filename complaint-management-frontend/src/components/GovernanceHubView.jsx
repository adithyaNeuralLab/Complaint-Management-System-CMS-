import { useState } from "react";
import { CATEGORIES, FACILITY_QR_POINTS } from "../constants/catalog.js";
import { governanceApi } from "../services/apiClient.js";
import { QrCodeBadge } from "./QrCodeBadge.jsx";

const SUBTABS = [
  ["bulletin", "Public Bulletin & Facility QRs"],
  ["polls", "Polls & Suggestions"],
  ["appointments", "Appointments & Minutes"],
  ["assets", "Assets & Dept Budgets"],
  ["parent", "Parent Consent Portal"],
];

export function GovernanceHubView({
  complaints,
  appointments,
  assets,
  budgets,
  polls,
  currentUser,
  demoMode,
  accessToken,
  onPrefillLocation,
  onSetAppointments,
  onSetAssets,
  onSetBudgets,
  onSetPolls,
  onToast,
}) {
  const [subtab, setSubtab] = useState("bulletin");
  const canManage = Boolean(
    currentUser &&
      ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(currentUser.role)
  );

  // Parent portal lookup state
  const [parentTicket, setParentTicket] = useState("");
  const [parentCode, setParentCode] = useState("");
  const [parentResult, setParentResult] = useState(null);

  // Appointment booking state
  const [aptForm, setAptForm] = useState({
    ticketId: "",
    officerName: "Prof. Raghavendra Kulkarni",
    officerRole: "HOD",
    department: "IT & Network Services",
    scheduledDate: "2026-12-10",
    timeSlot: "11:30 AM",
    mode: "In-Person",
    agenda: "",
  });

  // Poll / suggestion state
  const [pollForm, setPollForm] = useState({
    type: "suggestion",
    title: "",
    description: "",
    category: "Classroom",
    optionsCsv: "",
  });

  // Asset & budget state
  const [assetForm, setAssetForm] = useState({
    assetCode: "",
    name: "",
    category: "Classroom",
    location: "",
    warrantyUntil: "2028-12-31",
  });
  const [budgetForm, setBudgetForm] = useState({
    department: "Hostel & Residential",
    allocatedAmount: 100000,
    spentAmount: 15000,
    ticketId: "",
    description: "",
  });

  const publicIssues = complaints.filter(
    (c) => !c.is_confidential && c.category !== "Safety & Ethics" && !c.is_archived
  );

  const originUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";

  const handleParentLookup = async (e) => {
    e.preventDefault();
    if (demoMode) {
      const found = complaints.find(
        (c) =>
          c.complaint_id.toUpperCase() === parentTicket.trim().toUpperCase() &&
          c.parent_consent_enabled &&
          c.parent_access_code === parentCode.trim().toUpperCase()
      );
      if (!found) {
        setParentResult(null);
        return onToast("Invalid Ticket ID, missing student consent, or incorrect code.", "error");
      }
      setParentResult(found);
      return;
    }
    try {
      const data = await governanceApi.parentTrack(parentTicket.trim(), parentCode.trim());
      setParentResult(data);
    } catch (err) {
      setParentResult(null);
      onToast(err.message, "error");
    }
  };

  return (
    <section aria-label="Campus Governance and Operations Hub" className="governance-wrap">
      <div className="view-tabs view-tabs-wrap" role="tablist" aria-label="Governance modules">
        {SUBTABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subtab === key}
            className="view-tab-btn"
            onClick={() => setSubtab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {subtab === "bulletin" && (
        <div className="governance-grid-2">
          <div className="analytics-card">
            <h2>Public Campus Issue Bulletin Board</h2>
            <p className="cell-sub">
              Transparent status board of non-sensitive campus infrastructure issues (sensitive/confidential records excluded).
            </p>
            <div className="bulletin-list">
              {publicIssues.slice(0, 8).map((c) => (
                <article key={c.complaint_id} className="bulletin-card">
                  <div className="bulletin-top">
                    <strong>{c.complaint_id} · {c.category}</strong>
                    <span className={`badge badge-status-${(c.status || "Pending").toLowerCase().replace(/\s+/g, "-")}`}>
                      {c.status}
                    </span>
                  </div>
                  <p className="cell-sub">{c.location || c.campus_zone} · {c.date_submitted}</p>
                  <p style={{ margin: "6px 0 0", fontSize: "0.9rem" }}>{c.description}</p>
                </article>
              ))}
            </div>
          </div>

          <div className="analytics-card">
            <h2>Facility QR Code Reporting Stations</h2>
            <p className="cell-sub">
              Print &amp; post in classrooms, labs, washrooms, and hostels. Scanning opens the complaint form with location pre-filled.
            </p>
            <div className="qr-station-grid">
              {FACILITY_QR_POINTS.map((pt) => {
                const qrUrl = `${originUrl}/?location=${encodeURIComponent(pt.label)}&category=${encodeURIComponent(pt.category)}&zone=${encodeURIComponent(pt.zone)}`;
                return (
                  <div key={pt.code} className="qr-station-card">
                    <QrCodeBadge value={qrUrl} size={78} label={`Facility QR for ${pt.label}`} />
                    <div>
                      <strong>{pt.label}</strong>
                      <p className="cell-sub">{pt.category} · {pt.code}</p>
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => onPrefillLocation(pt)}
                      >
                        Simulate Scan / File Here
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subtab === "polls" && (
        <div className="governance-grid-2">
          <div className="analytics-card">
            <h2>Campus Polls &amp; Student Suggestions</h2>
            <div className="bulletin-list">
              {polls.map((item) => (
                <article key={item._id} className="bulletin-card">
                  <div className="bulletin-top">
                    <strong>{item.title}</strong>
                    <span className="meta-chip">{item.type === "poll" ? "Poll" : item.status || "Suggestion"}</span>
                  </div>
                  <p className="cell-sub">{item.category} · Posted by {item.authorName}</p>
                  <p style={{ margin: "6px 0" }}>{item.description}</p>
                  {item.type === "poll" && item.options?.length > 0 ? (
                    <div className="poll-options-list">
                      {item.options.map((opt, idx) => (
                        <button
                          key={opt.label}
                          type="button"
                          className="btn btn-xs btn-secondary poll-option-btn"
                          onClick={async () => {
                            if (demoMode) {
                              onSetPolls((prev) =>
                                prev.map((p) =>
                                  p._id === item._id
                                    ? {
                                        ...p,
                                        options: p.options.map((o, oi) =>
                                          oi === idx ? { ...o, votes: (o.votes || 0) + 1 } : o
                                        ),
                                      }
                                    : p
                                )
                              );
                              return onToast(`Voted "${opt.label}".`);
                            }
                            const updated = await governanceApi.votePoll(item._id, idx).catch(() => null);
                            if (updated) onSetPolls((prev) => prev.map((p) => (p._id === item._id ? updated : p)));
                          }}
                        >
                          <span>{opt.label}</span>
                          <strong>{opt.votes || 0} votes</strong>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={async () => {
                        if (demoMode) {
                          onSetPolls((prev) =>
                            prev.map((p) => (p._id === item._id ? { ...p, upvotes: (p.upvotes || 1) + 1 } : p))
                          );
                          return onToast("Upvoted suggestion.");
                        }
                        const updated = await governanceApi.votePoll(item._id).catch(() => null);
                        if (updated) onSetPolls((prev) => prev.map((p) => (p._id === item._id ? updated : p)));
                      }}
                    >
                      Upvote Idea ({item.upvotes || 1})
                    </button>
                  )}
                </article>
              ))}
            </div>
          </div>

          <form
            className="analytics-card"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pollForm.title.trim()) return;
              const payload = {
                type: pollForm.type,
                title: pollForm.title.trim(),
                description: pollForm.description.trim(),
                category: pollForm.category,
                options: pollForm.type === "poll" ? pollForm.optionsCsv.split(",").map((s) => s.trim()).filter(Boolean) : [],
              };
              if (demoMode || !accessToken) {
                onSetPolls((prev) => [
                  {
                    _id: `pol-${Date.now()}`,
                    ...payload,
                    options: payload.options.map((label) => ({ label, votes: 0 })),
                    upvotes: 1,
                    status: "Open",
                    authorName: currentUser?.name || "Student",
                  },
                  ...prev,
                ]);
                setPollForm({ type: "suggestion", title: "", description: "", category: "Classroom", optionsCsv: "" });
                return onToast("Published suggestion/poll (Demo).");
              }
              try {
                const created = await governanceApi.createPoll(accessToken, payload);
                onSetPolls((prev) => [created, ...prev]);
                setPollForm({ type: "suggestion", title: "", description: "", category: "Classroom", optionsCsv: "" });
                onToast("Published campus poll/suggestion.");
              } catch (err) {
                onToast(err.message, "error");
              }
            }}
          >
            <h2>Submit Campus Idea or Poll</h2>
            <div className="form-grid-2">
              <label className="form-field">
                <span className="form-label">Type</span>
                <select className="form-input form-input-sm" value={pollForm.type} onChange={(e) => setPollForm({ ...pollForm, type: e.target.value })}>
                  <option value="suggestion">Student Suggestion</option>
                  <option value="poll">Campus Poll</option>
                </select>
              </label>
              <label className="form-field">
                <span className="form-label">Category</span>
                <select className="form-input form-input-sm" value={pollForm.category} onChange={(e) => setPollForm({ ...pollForm, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <label className="form-field">
              <span className="form-label">Title</span>
              <input type="text" required className="form-input form-input-sm" value={pollForm.title} onChange={(e) => setPollForm({ ...pollForm, title: e.target.value })} placeholder="e.g., Add drinking water station near Lab 3" />
            </label>
            <label className="form-field">
              <span className="form-label">Details</span>
              <textarea rows={2} className="form-textarea" value={pollForm.description} onChange={(e) => setPollForm({ ...pollForm, description: e.target.value })} />
            </label>
            {pollForm.type === "poll" && (
              <label className="form-field">
                <span className="form-label">Poll Options (comma separated)</span>
                <input type="text" className="form-input form-input-sm" value={pollForm.optionsCsv} onChange={(e) => setPollForm({ ...pollForm, optionsCsv: e.target.value })} placeholder="Option A, Option B, Option C" />
              </label>
            )}
            <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: "8px" }}>Publish</button>
          </form>
        </div>
      )}

      {subtab === "appointments" && (
        <div className="governance-grid-2">
          <div className="analytics-card">
            <h2>Scheduled Grievance Meetings &amp; Minutes</h2>
            <div className="bulletin-list">
              {appointments.map((apt) => (
                <article key={apt._id} className="bulletin-card">
                  <div className="bulletin-top">
                    <strong>{apt.officerName} ({apt.officerRole})</strong>
                    <span className="meta-chip">{apt.status} · {apt.mode}</span>
                  </div>
                  <p className="cell-sub">{apt.scheduledDate} @ {apt.timeSlot} · Ticket {apt.ticketId || "General"}</p>
                  <p style={{ margin: "6px 0" }}>{apt.agenda}</p>
                  {apt.minutes && (
                    <p className="cell-sub"><strong>Minutes:</strong> {apt.minutes}</p>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={async () => {
                        const minutes = `Reviewed ${apt.ticketId || "grievance"} with ${apt.studentName}. Action items tracked & closed on ${new Date().toISOString().split("T")[0]}.`;
                        if (demoMode) {
                          onSetAppointments((prev) => prev.map((a) => (a._id === apt._id ? { ...a, status: "Completed", minutes } : a)));
                          return onToast("Logged meeting minutes & completed.");
                        }
                        const updated = await governanceApi.updateAppointment(accessToken, apt._id, { status: "Completed", minutes }).catch(() => null);
                        if (updated) onSetAppointments((prev) => prev.map((a) => (a._id === apt._id ? updated : a)));
                      }}
                    >
                      Mark Completed &amp; Generate Minutes
                    </button>
                  )}
                </article>
              ))}
            </div>
          </div>

          <form
            className="analytics-card"
            onSubmit={async (e) => {
              e.preventDefault();
              if (demoMode || !accessToken) {
                onSetAppointments((prev) => [
                  { _id: `apt-${Date.now()}`, ...aptForm, studentName: currentUser?.name || "Student", status: "Scheduled", minutes: "", actionItems: [] },
                  ...prev,
                ]);
                return onToast("Booked grievance appointment (Demo).");
              }
              try {
                const created = await governanceApi.createAppointment(accessToken, aptForm);
                onSetAppointments((prev) => [created, ...prev]);
                onToast("Booked appointment.");
              } catch (err) {
                onToast(err.message, "error");
              }
            }}
          >
            <h2>Book Meeting with Coordinator / HOD / Counsellor</h2>
            <div className="form-grid-2">
              <label className="form-field">
                <span className="form-label">Ticket ID (Optional)</span>
                <input type="text" className="form-input form-input-sm" value={aptForm.ticketId} onChange={(e) => setAptForm({ ...aptForm, ticketId: e.target.value })} placeholder="C002" />
              </label>
              <label className="form-field">
                <span className="form-label">Meeting Mode</span>
                <select className="form-input form-input-sm" value={aptForm.mode} onChange={(e) => setAptForm({ ...aptForm, mode: e.target.value })}>
                  <option value="In-Person">In-Person</option>
                  <option value="Video Call">Video Call</option>
                  <option value="Counselling">Counselling</option>
                </select>
              </label>
              <label className="form-field">
                <span className="form-label">Date</span>
                <input type="date" className="form-input form-input-sm" value={aptForm.scheduledDate} onChange={(e) => setAptForm({ ...aptForm, scheduledDate: e.target.value })} />
              </label>
              <label className="form-field">
                <span className="form-label">Slot</span>
                <input type="text" className="form-input form-input-sm" value={aptForm.timeSlot} onChange={(e) => setAptForm({ ...aptForm, timeSlot: e.target.value })} />
              </label>
            </div>
            <label className="form-field">
              <span className="form-label">Officer Name</span>
              <input type="text" className="form-input form-input-sm" value={aptForm.officerName} onChange={(e) => setAptForm({ ...aptForm, officerName: e.target.value })} />
            </label>
            <label className="form-field">
              <span className="form-label">Discussion Agenda</span>
              <textarea rows={2} className="form-textarea" value={aptForm.agenda} onChange={(e) => setAptForm({ ...aptForm, agenda: e.target.value })} placeholder="Agenda or unresolved follow-up topic" />
            </label>
            <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: "8px" }}>Schedule Meeting</button>
          </form>
        </div>
      )}

      {subtab === "assets" && (
        <div className="governance-grid-2">
          <div className="analytics-card">
            <h2>Campus Infrastructure Assets &amp; Warranty Tracker</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th>Warranty / Service</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a._id || a.assetCode}>
                      <td><strong>{a.assetCode}</strong><br /><span className="cell-sub">{a.name}</span></td>
                      <td>{a.location}</td>
                      <td><span className="meta-chip">{a.status}</span></td>
                      <td>Warr: {a.warrantyUntil}<br /><span className="cell-sub">Next: {a.nextServiceAt}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && (
              <form
                className="form-grid-2"
                style={{ marginTop: "12px" }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!assetForm.assetCode || !assetForm.name) return;
                  if (demoMode) {
                    onSetAssets((prev) => [{ _id: `ast-${Date.now()}`, ...assetForm, status: "Operational", nextServiceAt: "2027-01-15" }, ...prev]);
                    setAssetForm({ assetCode: "", name: "", category: "Classroom", location: "", warrantyUntil: "2028-12-31" });
                    return onToast("Added campus asset (Demo).");
                  }
                  const created = await governanceApi.createAsset(accessToken, assetForm).catch(() => null);
                  if (created) {
                    onSetAssets((prev) => [created, ...prev]);
                    setAssetForm({ assetCode: "", name: "", category: "Classroom", location: "", warrantyUntil: "2028-12-31" });
                    onToast("Registered asset.");
                  }
                }}
              >
                <input type="text" placeholder="AST-CODE" className="form-input form-input-sm" value={assetForm.assetCode} onChange={(e) => setAssetForm({ ...assetForm, assetCode: e.target.value })} />
                <input type="text" placeholder="Equipment Name" className="form-input form-input-sm" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} />
                <input type="text" placeholder="Room / Building" className="form-input form-input-sm" value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} />
                <button type="submit" className="btn btn-primary btn-sm">Add Asset</button>
              </form>
            )}
          </div>

          <div className="analytics-card">
            <h2>Department Maintenance Budget &amp; E-Signed Releases</h2>
            <div className="bulletin-list">
              {budgets.map((b) => {
                const pct = b.allocatedAmount > 0 ? Math.min(100, Math.round((b.spentAmount / b.allocatedAmount) * 100)) : 0;
                return (
                  <article key={b._id} className="bulletin-card">
                    <div className="bulletin-top">
                      <strong>{b.department}</strong>
                      <span className="meta-chip">{pct}% used</span>
                    </div>
                    <p className="cell-sub">
                      Spent ₹{Number(b.spentAmount || 0).toLocaleString()} / ₹{Number(b.allocatedAmount || 0).toLocaleString()} · Sig: {b.eSignatureHash}
                    </p>
                    <p style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>{b.description}</p>
                  </article>
                );
              })}
            </div>
            {canManage && (
              <form
                className="form-grid-2"
                style={{ marginTop: "12px" }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (demoMode) {
                    onSetBudgets((prev) => [{ _id: `bud-${Date.now()}`, ...budgetForm, eSignatureHash: "ESIG-DEMO" }, ...prev]);
                    return onToast("Logged maintenance budget allocation (Demo).");
                  }
                  const created = await governanceApi.createBudget(accessToken, budgetForm).catch(() => null);
                  if (created) {
                    onSetBudgets((prev) => [created, ...prev]);
                    onToast("Logged budget expenditure.");
                  }
                }}
              >
                <input type="text" className="form-input form-input-sm" value={budgetForm.department} onChange={(e) => setBudgetForm({ ...budgetForm, department: e.target.value })} placeholder="Department" />
                <input type="number" className="form-input form-input-sm" value={budgetForm.spentAmount} onChange={(e) => setBudgetForm({ ...budgetForm, spentAmount: Number(e.target.value) })} placeholder="Spent Amount" />
                <input type="text" className="form-input form-input-sm" value={budgetForm.description} onChange={(e) => setBudgetForm({ ...budgetForm, description: e.target.value })} placeholder="Expense note" />
                <button type="submit" className="btn btn-primary btn-sm">Log Expense</button>
              </form>
            )}
          </div>
        </div>
      )}

      {subtab === "parent" && (
        <div className="analytics-card">
          <h2>Parent / Guardian Consent-Verified Tracking Portal</h2>
          <p className="cell-sub">
            Students can enable Guardian Consent inside any ticket details view to generate a secure Consent Access Code (<code>PAR-XXXX</code>).
          </p>
          <form className="report-controls" onSubmit={handleParentLookup} style={{ marginTop: "12px" }}>
            <input
              type="text"
              required
              className="form-input form-input-sm"
              placeholder="Ticket ID (e.g. C001)"
              value={parentTicket}
              onChange={(e) => setParentTicket(e.target.value)}
            />
            <input
              type="text"
              required
              className="form-input form-input-sm"
              placeholder="Parent Consent Code (e.g. PAR-4A12)"
              value={parentCode}
              onChange={(e) => setParentCode(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm">Verify &amp; View Status</button>
          </form>

          {parentResult && (
            <div className="bulletin-card" style={{ marginTop: "14px" }}>
              <strong>{parentResult.complaint_id} · {parentResult.category} ({parentResult.status})</strong>
              <p className="cell-sub">Department: {parentResult.department} · Assignee: {parentResult.assigned_to} · Priority: {parentResult.priority}</p>
              <p>{parentResult.ai_summary || parentResult.description}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
