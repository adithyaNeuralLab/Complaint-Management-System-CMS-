import { useCallback, useEffect, useState } from "react";
import { CATEGORIES } from "../constants/complaints.js";
import { feedbackApi } from "../services/apiClient.js";

const DEMO_YOU_SAID = {
  stats: {
    totalFixed: 2,
    avgCsat: 4.5,
    npsScore: 50,
    avgResolutionHours: 48,
    categoriesImproved: ["Canteen", "Classroom"],
  },
  items: [
    {
      complaint_id: "C004",
      category: "Classroom",
      department: "Academic Facilities",
      campus_zone: "Academic Block A",
      location: "Lecture Hall A-204",
      youSaid: "HDMI projector coupler loose and color wheel flickering during morning lectures.",
      weDid: "Replaced faulty HDMI coupler and recalibrated projector color wheel.",
      resolvedDate: "2026-11-30",
      resolutionHours: 48,
      upvotes: 6,
      csat: 5,
    },
    {
      complaint_id: "C005",
      category: "Canteen",
      department: "Food & Catering",
      campus_zone: "Main Food Court",
      location: "Main Food Court · North Counter",
      youSaid: "Drinking water dispenser near the north counter has low flow and red filter indicator.",
      weDid: "RO cartridge replaced and dispenser sanitized.",
      resolvedDate: "2026-12-01",
      resolutionHours: 48,
      upvotes: 4,
      csat: 4,
    },
  ],
};

const DEMO_RECOGNITION = {
  leaderboard: [
    {
      officerName: "Vikram Menon (Hostel Manager)",
      role: "Department Coordinator",
      department: "Hostel & Residential",
      resolvedCount: 4,
      avgResolutionHours: 18,
      avgCsat: 4.8,
      npsScore: 75,
      reopenRatePct: 0,
      slaCompliancePct: 95,
      compositeScore: 95,
      badges: [
        { id: "fast_responder", label: "Fast Responder", description: "Avg resolution ≤ 24h" },
        { id: "top_rated", label: "Top Rated", description: "CSAT ≥ 4.5/5" },
        { id: "sla_champion", label: "SLA Champion", description: "SLA ≥ 90%" },
      ],
    },
  ],
  campusHeroes: [
    {
      studentName: "Aarav Sharma",
      department: "Computer Science",
      fixedReports: 2,
      communityUpvotes: 9,
      tier: "Community Builder",
      recentFixes: [{ complaint_id: "C004", category: "Classroom", location: "Lecture Hall A-204" }],
    },
  ],
  overallMetrics: {
    totalComplaints: 6,
    resolvedCount: 2,
    avgCsat: 4.5,
    npsScore: 50,
    overallReopenRatePct: 0,
    overallSlaCompliancePct: 83,
  },
  myPrivacy: { leaderboardOptIn: true, campusHeroOptIn: true },
};

const DEMO_DEPT_SCORECARDS = [
  {
    department: "Academic Facilities",
    totalTickets: 2,
    resolvedCount: 1,
    openCount: 1,
    avgResolutionHours: 48,
    avgCsat: 5,
    npsScore: 100,
    reopenCount: 0,
    reopenRatePct: 0,
    slaCompliancePct: 100,
    monthlyTrend: [{ month: "2026-12", total: 2, resolved: 1, avgCsat: 5, slaCompliancePct: 100, reopenRatePct: 0 }],
  },
];

export function FeedbackImpactView({ currentUser, accessToken, demoMode, onToast, t }) {
  const role = currentUser?.role || "";
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(role);
  const isAdmin = ["Administrator", "Super Administrator"].includes(role);

  const [subTab, setSubTab] = useState("you-said");

  // You Said, We Did
  const [youSaidData, setYouSaidData] = useState(DEMO_YOU_SAID);
  const [categoryFilter, setCategoryFilter] = useState("All");

  // Truly Anonymous Report & Tracker
  const [captcha, setCaptcha] = useState({ question: "What is 7 + 4?", challengeToken: "demo-token" });
  const [anonForm, setAnonForm] = useState({
    category: "Safety & Ethics",
    campus_zone: "Main Campus",
    location: "",
    description: "",
    is_confidential: true,
    optionalContact: "",
    captchaAnswer: "",
  });
  const [anonReceipt, setAnonReceipt] = useState(null);
  const [submittingAnon, setSubmittingAnon] = useState(false);

  const [trackToken, setTrackToken] = useState("");
  const [trackedAnon, setTrackedAnon] = useState(null);
  const [anonReply, setAnonReply] = useState("");

  // Scorecards & Recognition
  const [recognition, setRecognition] = useState(DEMO_RECOGNITION);
  const [scorecards, setScorecards] = useState({
    officerScorecards: DEMO_RECOGNITION.leaderboard,
    departmentScorecards: DEMO_DEPT_SCORECARDS,
  });
  const [privacy, setPrivacy] = useState({ leaderboardOptIn: true, campusHeroOptIn: true });

  // Admin Survey Templates & Reminders
  const [surveyConfig, setSurveyConfig] = useState({
    reopenWindowDays: 14,
    surveyReminderAfterHours: 24,
    templates: {},
  });
  const [editCategory, setEditCategory] = useState("Hostel");
  const [newQuestionPrompt, setNewQuestionPrompt] = useState("");
  const [newQuestionType, setNewQuestionType] = useState("rating");
  const [reminderResult, setReminderResult] = useState(null);

  const loadYouSaid = useCallback(async () => {
    if (demoMode) {
      setYouSaidData({
        ...DEMO_YOU_SAID,
        items:
          categoryFilter === "All"
            ? DEMO_YOU_SAID.items
            : DEMO_YOU_SAID.items.filter((i) => i.category === categoryFilter),
      });
      return;
    }
    try {
      const data = await feedbackApi.getYouSaidWeDid(categoryFilter);
      setYouSaidData(data);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [categoryFilter, demoMode, onToast]);

  const loadCaptcha = useCallback(async () => {
    if (demoMode) {
      setCaptcha({ question: "What is 8 + 5?", challengeToken: "demo-captcha" });
      return;
    }
    try {
      const data = await feedbackApi.getAnonymousCaptcha();
      setCaptcha(data);
    } catch {
      // Keep existing captcha if offline
    }
  }, [demoMode]);

  const loadRecognitionAndScorecards = useCallback(async () => {
    if (demoMode) return;
    try {
      const rec = await feedbackApi.getRecognition(accessToken);
      setRecognition(rec);
      if (rec.myPrivacy) setPrivacy(rec.myPrivacy);
      if (isStaff && accessToken) {
        const sc = await feedbackApi.getScorecards(accessToken);
        setScorecards(sc);
      }
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [accessToken, demoMode, isStaff, onToast]);

  const loadSurveyConfig = useCallback(async () => {
    if (demoMode) return;
    try {
      const cfg = await feedbackApi.getSurveyTemplates();
      setSurveyConfig(cfg);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [demoMode, onToast]);

  useEffect(() => {
    if (subTab === "you-said") void loadYouSaid();
    if (subTab === "anonymous") void loadCaptcha();
    if (subTab === "scorecards") void loadRecognitionAndScorecards();
    if (subTab === "surveys" && isAdmin) void loadSurveyConfig();
  }, [subTab, isAdmin, loadYouSaid, loadCaptcha, loadRecognitionAndScorecards, loadSurveyConfig]);

  const handleAnonSubmit = async (e) => {
    e.preventDefault();
    setSubmittingAnon(true);
    try {
      if (demoMode) {
        setAnonReceipt({
          complaint_id: `C${Math.floor(100 + Math.random() * 899)}`,
          oneTimeTrackingToken: `ANON-DEMO-${Math.floor(1000 + Math.random() * 8999)}-9A2F`,
          encryptedContactStored: Boolean(anonForm.optionalContact),
          warning: "Save this one-time token — it cannot be recovered.",
        });
        onToast?.("Submitted truly anonymous report (Demo).", "success");
        return;
      }
      const res = await feedbackApi.submitAnonymous({
        ...anonForm,
        captchaToken: captcha.challengeToken,
      });
      setAnonReceipt(res);
      setAnonForm((prev) => ({
        ...prev,
        location: "",
        description: "",
        optionalContact: "",
        captchaAnswer: "",
      }));
      void loadCaptcha();
      onToast?.("Anonymous report filed — save your one-time tracking token!", "success");
    } catch (err) {
      onToast?.(err.message, "error");
      void loadCaptcha();
    } finally {
      setSubmittingAnon(false);
    }
  };

  const handleTrackAnonymous = async (e) => {
    e.preventDefault();
    if (!trackToken.trim()) return;
    if (demoMode) {
      setTrackedAnon({
        complaint: {
          complaint_id: "C701",
          category: "Safety & Ethics",
          status: "In Progress",
          location: "Main Campus",
          description: "Anonymous report tracked via one-time token (Demo).",
          comments: [],
        },
        encryptedContactConfigured: true,
      });
      return;
    }
    try {
      const res = await feedbackApi.trackAnonymous(trackToken.trim());
      setTrackedAnon(res);
    } catch (err) {
      setTrackedAnon(null);
      onToast?.(err.message, "error");
    }
  };

  const handleAnonymousReply = async (e) => {
    e.preventDefault();
    if (!anonReply.trim() || !trackToken.trim()) return;
    if (demoMode) {
      setTrackedAnon((prev) =>
        prev
          ? {
              ...prev,
              complaint: {
                ...prev.complaint,
                comments: [
                  ...(prev.complaint.comments || []),
                  { author: "Anonymous Reporter", message: anonReply.trim(), created_at: new Date().toISOString() },
                ],
              },
            }
          : prev
      );
      setAnonReply("");
      return;
    }
    try {
      const res = await feedbackApi.replyAnonymous(trackToken.trim(), anonReply.trim());
      setTrackedAnon((prev) => ({ ...prev, complaint: res.complaint }));
      setAnonReply("");
      onToast?.("Anonymous follow-up posted.", "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handlePrivacyChange = async (field, value) => {
    const next = { ...privacy, [field]: value };
    setPrivacy(next);
    if (demoMode || !accessToken) {
      onToast?.("Updated privacy opt-in preference (Demo).", "success");
      return;
    }
    try {
      await feedbackApi.updatePrivacy(accessToken, next);
      onToast?.("Privacy preference updated.", "success");
      await loadRecognitionAndScorecards();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleAddCategoryQuestion = async () => {
    if (!newQuestionPrompt.trim()) return;
    const currentList = surveyConfig.templates?.[editCategory] || [];
    const nextTemplates = {
      ...surveyConfig.templates,
      [editCategory]: [
        ...currentList,
        {
          questionId: `q_${Date.now()}`,
          prompt: newQuestionPrompt.trim(),
          type: newQuestionType,
        },
      ],
    };
    setSurveyConfig((prev) => ({ ...prev, templates: nextTemplates }));
    setNewQuestionPrompt("");
    if (demoMode || !accessToken) {
      onToast?.(`Added survey question for ${editCategory} (Demo).`, "success");
      return;
    }
    try {
      const updated = await feedbackApi.updateSurveyTemplates(accessToken, {
        surveyTemplatesByCategory: nextTemplates,
      });
      setSurveyConfig(updated);
      onToast?.(`Saved survey template for ${editCategory}.`, "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleSavePolicyNumbers = async () => {
    if (demoMode || !accessToken) {
      onToast?.("Saved reopen & reminder policy (Demo).", "success");
      return;
    }
    try {
      const updated = await feedbackApi.updateSurveyTemplates(accessToken, {
        reopenWindowDays: Number(surveyConfig.reopenWindowDays) || 14,
        surveyReminderAfterHours: Number(surveyConfig.surveyReminderAfterHours) || 24,
      });
      setSurveyConfig(updated);
      onToast?.("Updated reopen window and reminder settings.", "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleRunReminders = async () => {
    if (demoMode || !accessToken) {
      setReminderResult({ checked: 3, remindersSent: 1, ticketIds: ["C004"], afterHours: 24 });
      onToast?.("Dispatched CSAT/NPS survey reminders (Demo).", "success");
      return;
    }
    try {
      const res = await feedbackApi.runSurveyReminders(accessToken, {
        afterHours: Number(surveyConfig.surveyReminderAfterHours) || 24,
      });
      setReminderResult(res);
      onToast?.(`Sent ${res.remindersSent} survey reminder(s).`, "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const tr = (key, fallback) => (t ? t(key, fallback) : fallback);

  return (
    <section className="notif-center-wrap" aria-label="Feedback, Impact, Anonymous Reporting & Recognition">
      <div className="subtab-bar" role="tablist" aria-label="Impact & Feedback sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "you-said"}
          className={`btn btn-sm ${subTab === "you-said" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setSubTab("you-said")}
        >
          {tr("impact.youSaidWeDid", "You Said, We Did")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "anonymous"}
          className={`btn btn-sm ${subTab === "anonymous" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setSubTab("anonymous")}
        >
          {tr("impact.anonymousPortal", "Anonymous Report (No Login)")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "scorecards"}
          className={`btn btn-sm ${subTab === "scorecards" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setSubTab("scorecards")}
        >
          {tr("impact.scorecardsAndHeroes", "Scorecards & Campus Heroes")}
        </button>
        {isAdmin && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "surveys"}
            className={`btn btn-sm ${subTab === "surveys" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("surveys")}
          >
            {tr("impact.surveyConfig", "Survey Config & Reminders")}
          </button>
        )}
      </div>

      {/* 1. AUTO-GENERATED "YOU SAID, WE DID" PUBLIC PAGE */}
      {subTab === "you-said" && (
        <div className="notif-panel">
          <div className="notif-kpi-strip">
            <div className="notif-kpi">
              <span>Campus Issues Fixed</span>
              <strong>{youSaidData.stats?.totalFixed ?? 0}</strong>
            </div>
            <div className="notif-kpi">
              <span>Average CSAT</span>
              <strong>{youSaidData.stats?.avgCsat ? `${youSaidData.stats.avgCsat} / 5` : "—"}</strong>
            </div>
            <div className="notif-kpi">
              <span>Net Promoter Score (NPS)</span>
              <strong>{youSaidData.stats?.npsScore !== null && youSaidData.stats?.npsScore !== undefined ? youSaidData.stats.npsScore : "—"}</strong>
            </div>
            <div className="notif-kpi">
              <span>Avg Resolution Time</span>
              <strong>{youSaidData.stats?.avgResolutionHours ? `${youSaidData.stats.avgResolutionHours}h` : "—"}</strong>
            </div>
          </div>

          <div className="notif-filter-bar">
            <h3 style={{ margin: 0 }}>You Said, We Did — Verified Campus Improvements</h3>
            <select
              aria-label="Filter You Said We Did by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="notif-grid-3">
            {(youSaidData.items || []).map((item) => (
              <article key={item.complaint_id} className="notif-card ysyd-card">
                <div className="notif-dlq-header">
                  <strong>
                    {item.category} · <code>{item.complaint_id}</code>
                  </strong>
                  <span className="meta-chip">{item.resolvedDate}</span>
                </div>
                <p className="muted-text" style={{ margin: 0 }}>
                  {item.location} · {item.department}
                </p>
                <div className="ysyd-box">
                  <strong>You said:</strong> {item.youSaid}
                </div>
                <div className="ysyd-box ysyd-done">
                  <strong>We did:</strong> {item.weDid}
                </div>
                <div className="notif-inline-actions">
                  <span className="meta-chip">👍 {item.upvotes} supported</span>
                  {item.csat && <span className="meta-chip">★ {item.csat}/5 CSAT</span>}
                  {item.resolutionHours && <span className="meta-chip">⏱ {item.resolutionHours}h</span>}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* 2. TRULY ANONYMOUS REPORTING (NO LOGIN + CAPTCHA + ONE-TIME TOKEN + ENCRYPTED CONTACT) */}
      {subTab === "anonymous" && (
        <div className="notif-template-layout">
          <form className="notif-card" onSubmit={handleAnonSubmit}>
            <h3>Submit Truly Anonymous Report (Zero Login)</h3>
            <p className="muted-text">
              Your identity and IP address are never stored. You will receive a single-use tracking
              token hashed with SHA-256. Any optional contact address is encrypted at rest with AES-256-GCM.
            </p>
            <label className="form-field">
              <span>Category</span>
              <select
                aria-label="Anonymous report category"
                value={anonForm.category}
                onChange={(e) => setAnonForm((f) => ({ ...f, category: e.target.value }))}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Location</span>
              <input
                type="text"
                required
                aria-label="Anonymous report location"
                placeholder="e.g. Library Stairwell B"
                value={anonForm.location}
                onChange={(e) => setAnonForm((f) => ({ ...f, location: e.target.value }))}
              />
            </label>
            <label className="form-field">
              <span>Description</span>
              <textarea
                rows={3}
                required
                aria-label="Anonymous report description"
                placeholder="Describe the issue clearly without including your name..."
                value={anonForm.description}
                onChange={(e) => setAnonForm((f) => ({ ...f, description: e.target.value }))}
              />
            </label>
            <label className="form-field">
              <span>Optional Encrypted Contact Channel (AES-256-GCM)</span>
              <input
                type="text"
                aria-label="Optional encrypted contact"
                placeholder="Optional burner email for status alerts (never shown to staff)"
                value={anonForm.optionalContact}
                onChange={(e) => setAnonForm((f) => ({ ...f, optionalContact: e.target.value }))}
              />
            </label>
            <div className="ysyd-box">
              <strong>Anti-Spam CAPTCHA:</strong> {captcha.question}
              <div className="notif-inline-actions" style={{ marginTop: "6px" }}>
                <input
                  type="text"
                  required
                  aria-label="CAPTCHA answer"
                  placeholder="Enter numeric answer"
                  value={anonForm.captchaAnswer}
                  onChange={(e) => setAnonForm((f) => ({ ...f, captchaAnswer: e.target.value }))}
                />
                <button type="button" className="btn btn-xs btn-secondary" onClick={loadCaptcha}>
                  Refresh
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={submittingAnon}>
              {submittingAnon ? "Submitting..." : "Submit Anonymously"}
            </button>

            {anonReceipt && (
              <div className="conflict-alert-banner" role="status">
                <div>
                  <strong>One-Time Tracking Token (Save Now!):</strong>{" "}
                  <code>{anonReceipt.oneTimeTrackingToken}</code>
                  <p className="cell-sub" style={{ margin: "4px 0 0" }}>
                    Ticket {anonReceipt.complaint_id} · {anonReceipt.warning}
                  </p>
                </div>
              </div>
            )}
          </form>

          <div className="notif-card">
            <h3>Track or Reply with One-Time Token</h3>
            <form className="notif-inline-actions" onSubmit={handleTrackAnonymous}>
              <input
                type="text"
                aria-label="Anonymous tracking token"
                placeholder="ANON-XXXX-XXXX-XXXX"
                value={trackToken}
                onChange={(e) => setTrackToken(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Track Token
              </button>
            </form>

            {trackedAnon?.complaint && (
              <div className="ysyd-box">
                <p>
                  <strong>{trackedAnon.complaint.complaint_id}</strong> ·{" "}
                  {trackedAnon.complaint.status} · {trackedAnon.complaint.category}
                </p>
                <p>{trackedAnon.complaint.description}</p>
                {(trackedAnon.complaint.comments || []).map((c, i) => (
                  <div key={i} className="cell-sub">
                    <strong>{c.author}:</strong> {c.message}
                  </div>
                ))}
                <form className="notif-inline-actions" onSubmit={handleAnonymousReply} style={{ marginTop: "8px" }}>
                  <input
                    type="text"
                    aria-label="Anonymous follow-up reply"
                    placeholder="Add anonymous follow-up..."
                    value={anonReply}
                    onChange={(e) => setAnonReply(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-xs">
                    Send Reply
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. SCORECARDS, OPT-IN LEADERBOARD, BADGES & CAMPUS HEROES */}
      {subTab === "scorecards" && (
        <div className="notif-panel">
          {(currentUser || demoMode) && (
            <div className="notif-card">
              <h3>Recognition Privacy Controls (Opt-In)</h3>
              <div className="notif-inline-actions">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={Boolean(privacy.leaderboardOptIn)}
                    onChange={(e) => handlePrivacyChange("leaderboardOptIn", e.target.checked)}
                  />
                  <span>Show my name on Officer Leaderboard</span>
                </label>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={Boolean(privacy.campusHeroOptIn)}
                    onChange={(e) => handlePrivacyChange("campusHeroOptIn", e.target.checked)}
                  />
                  <span>Show my name on Student &ldquo;Campus Hero&rdquo; Board</span>
                </label>
              </div>
            </div>
          )}

          <div className="notif-card">
            <h3>Officer Recognition &amp; Opt-In Leaderboard</h3>
            <div className="table-scroll">
              <table className="notif-matrix-table">
                <thead>
                  <tr>
                    <th>Officer</th>
                    <th>Department</th>
                    <th>Avg Res.</th>
                    <th>CSAT</th>
                    <th>NPS</th>
                    <th>Reopen Rate</th>
                    <th>SLA</th>
                    <th>Badges</th>
                  </tr>
                </thead>
                <tbody>
                  {(recognition.leaderboard || []).map((o) => (
                    <tr key={o.officerName}>
                      <td>
                        <strong>{o.officerName}</strong>
                        <div className="muted-text">{o.role}</div>
                      </td>
                      <td>{o.department}</td>
                      <td>{o.avgResolutionHours !== null ? `${o.avgResolutionHours}h` : "—"}</td>
                      <td>{o.avgCsat !== null ? `${o.avgCsat}/5` : "—"}</td>
                      <td>{o.npsScore !== null ? o.npsScore : "—"}</td>
                      <td>{o.reopenRatePct}%</td>
                      <td>{o.slaCompliancePct}%</td>
                      <td>
                        <div className="notif-var-chips">
                          {(o.badges || []).map((b) => (
                            <span key={b.id} className="badge-recognition" title={b.description}>
                              🏅 {b.label}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {isStaff && (
            <div className="notif-card">
              <h3>Department Scorecards &amp; Monthly Trends</h3>
              <div className="table-scroll">
                <table className="notif-matrix-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Resolved / Total</th>
                      <th>Avg Res.</th>
                      <th>CSAT / NPS</th>
                      <th>Reopen Rate</th>
                      <th>SLA Compliance</th>
                      <th>Latest Month Trend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(scorecards.departmentScorecards || []).map((d) => {
                      const latest = d.monthlyTrend?.[d.monthlyTrend.length - 1];
                      return (
                        <tr key={d.department}>
                          <td><strong>{d.department}</strong></td>
                          <td>{d.resolvedCount} / {d.totalTickets}</td>
                          <td>{d.avgResolutionHours !== null ? `${d.avgResolutionHours}h` : "—"}</td>
                          <td>{d.avgCsat ?? "—"} / {d.npsScore ?? "—"}</td>
                          <td>{d.reopenRatePct}%</td>
                          <td>{d.slaCompliancePct}%</td>
                          <td>
                            {latest
                              ? `${latest.month}: ${latest.resolved}/${latest.total} fixed (${latest.slaCompliancePct}% SLA)`
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="notif-card">
            <h3>Campus Hero Board (Opt-In Students Whose Reports Led to Fixes)</h3>
            <div className="notif-grid-3">
              {(recognition.campusHeroes || []).map((hero) => (
                <div key={hero.studentName} className="ysyd-box">
                  <div className="notif-dlq-header">
                    <strong>🌟 {hero.studentName}</strong>
                    <span className="badge-recognition">{hero.tier}</span>
                  </div>
                  <p className="muted-text" style={{ margin: "4px 0" }}>
                    {hero.department} · {hero.fixedReports} fix(es) · {hero.communityUpvotes} upvotes
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. ADMIN SURVEY TEMPLATES, REOPEN POLICY & AUTO REMINDERS */}
      {subTab === "surveys" && isAdmin && (
        <div className="notif-panel">
          <div className="notif-card">
            <h3>Reopen Window &amp; Automatic Survey Reminders</h3>
            <div className="notif-time-row">
              <label className="form-field">
                <span>Reopen Window (Days after resolution)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  aria-label="Reopen window days"
                  value={surveyConfig.reopenWindowDays}
                  onChange={(e) =>
                    setSurveyConfig((c) => ({ ...c, reopenWindowDays: Number(e.target.value) }))
                  }
                />
              </label>
              <label className="form-field">
                <span>Survey Reminder Delay (Hours)</span>
                <input
                  type="number"
                  min={1}
                  max={336}
                  aria-label="Survey reminder hours"
                  value={surveyConfig.surveyReminderAfterHours}
                  onChange={(e) =>
                    setSurveyConfig((c) => ({ ...c, surveyReminderAfterHours: Number(e.target.value) }))
                  }
                />
              </label>
            </div>
            <div className="notif-inline-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={handleSavePolicyNumbers}>
                Save Policy
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRunReminders}>
                Send Survey Reminders Now
              </button>
            </div>
            {reminderResult && (
              <p className="cell-sub">
                Checked {reminderResult.checked} resolved tickets · Sent {reminderResult.remindersSent} reminder(s).
              </p>
            )}
          </div>

          <div className="notif-card">
            <h3>Configurable Survey Questions per Category</h3>
            <label className="form-field">
              <span>Category</span>
              <select
                aria-label="Survey template category"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
              >
                {["Default", ...CATEGORIES].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <ul>
              {(surveyConfig.templates?.[editCategory] || []).map((q) => (
                <li key={q.questionId}>
                  <strong>[{q.type}]</strong> {q.prompt}
                </li>
              ))}
            </ul>
            <div className="notif-inline-actions">
              <input
                type="text"
                aria-label="New survey question prompt"
                placeholder="Add category-specific survey question..."
                value={newQuestionPrompt}
                onChange={(e) => setNewQuestionPrompt(e.target.value)}
              />
              <select
                aria-label="New survey question type"
                value={newQuestionType}
                onChange={(e) => setNewQuestionType(e.target.value)}
              >
                <option value="rating">Rating (1–5)</option>
                <option value="boolean">Yes / No</option>
                <option value="text">Free Text</option>
              </select>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddCategoryQuestion}>
                Add Question
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
