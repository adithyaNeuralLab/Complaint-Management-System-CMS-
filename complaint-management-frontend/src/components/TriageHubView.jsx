import { useEffect, useState } from "react";
import { ASSIGNEES, CATEGORIES, PRIORITIES } from "../constants/complaints.js";
import { triageApi } from "../services/apiClient.js";

const SUBTABS = [
  ["at-risk", "At-Risk SLA Queue"],
  ["clusters", "Incident Clusters"],
  ["rules", "Triage Rules"],
  ["eval", "Model Evaluation"],
];

const CONDITION_FIELDS = [
  ["category", "Category"],
  ["campus_zone", "Campus Zone"],
  ["priority", "Priority"],
  ["status", "Status"],
  ["description", "Description"],
  ["location", "Location"],
  ["sentiment_label", "Sentiment Label"],
  ["upvote_count", "Upvote Count"],
  ["age_hours", "Ticket Age (Hours)"],
  ["is_emergency", "Is Emergency SOS"],
];

const CONDITION_OPERATORS = [
  ["equals", "equals"],
  ["not_equals", "not equals"],
  ["contains", "contains"],
  ["gte", ">="],
  ["lte", "<="],
  ["in", "in (comma list)"],
];

const DEMO_RULES = [
  {
    rule_id: "RULE-001",
    name: "Safety & Emergency Auto-Escalation",
    description: "Escalate Safety & Ethics or Emergency SOS tickets immediately with High priority.",
    enabled: true,
    priorityOrder: 1,
    matchMode: "ANY",
    conditions: [{ field: "category", operator: "equals", value: "Safety & Ethics" }],
    actions: { setPriority: "High", escalate: true, assignTo: "Adithya M (System Admin)" },
  },
  {
    rule_id: "RULE-002",
    name: "High-Upvote Hostel Surge",
    description: "Boost Hostel complaints with 3+ upvotes to High priority.",
    enabled: true,
    priorityOrder: 2,
    matchMode: "ALL",
    conditions: [
      { field: "category", operator: "equals", value: "Hostel" },
      { field: "upvote_count", operator: "gte", value: 3 },
    ],
    actions: { setPriority: "High", assignTo: "Vikram Menon (Hostel Manager)" },
  },
];

function evaluateDemoCondition(cond, ticket) {
  const rawVal =
    cond.field === "sentiment_label"
      ? ticket.sentiment?.label || "Neutral"
      : cond.field === "age_hours"
        ? 24
        : ticket[cond.field];
  if (cond.operator === "equals") {
    return String(rawVal ?? "").toLowerCase() === String(cond.value ?? "").toLowerCase();
  }
  if (cond.operator === "not_equals") {
    return String(rawVal ?? "").toLowerCase() !== String(cond.value ?? "").toLowerCase();
  }
  if (cond.operator === "contains") {
    return String(rawVal ?? "").toLowerCase().includes(String(cond.value ?? "").toLowerCase());
  }
  if (cond.operator === "gte") return Number(rawVal || 0) >= Number(cond.value || 0);
  if (cond.operator === "lte") return Number(rawVal || 0) <= Number(cond.value || 0);
  if (cond.operator === "in") {
    const items = String(cond.value || "")
      .split(",")
      .map((s) => s.trim().toLowerCase());
    return items.includes(String(rawVal ?? "").toLowerCase());
  }
  return false;
}

export function TriageHubView({
  complaints = [],
  currentUser,
  demoMode,
  accessToken,
  onOpenTicket,
  onRefreshComplaints,
  onToast,
}) {
  const [subtab, setSubtab] = useState("at-risk");
  const [horizonHours, setHorizonHours] = useState(12);
  const [atRiskData, setAtRiskData] = useState({ totalOpen: 0, atRiskCount: 0, queue: [] });
  const [clusters, setClusters] = useState([]);
  const [rules, setRules] = useState(DEMO_RULES);
  const [evalReport, setEvalReport] = useState(null);
  const [busy, setBusy] = useState(false);

  const [whyAssigned, setWhyAssigned] = useState(null);
  const [rescoreSummary, setRescoreSummary] = useState(null);
  const [propagateStatus, setPropagateStatus] = useState("Resolved");
  const [propagateNote, setPropagateNote] = useState("");
  const [simResult, setSimResult] = useState(null);

  const [ruleForm, setRuleForm] = useState({
    name: "",
    description: "",
    matchMode: "ALL",
    field: "category",
    operator: "equals",
    value: "Hostel",
    setPriority: "High",
    assignTo: ASSIGNEES[0] || "",
    escalate: false,
  });

  const canManageRules = Boolean(
    demoMode || ["Administrator", "Super Administrator", "HOD"].includes(currentUser?.role || "")
  );

  const buildDemoAtRisk = (hrs) => {
    const open = complaints.filter((c) => c.status !== "Resolved");
    const queue = open.slice(0, 6).map((c, idx) => ({
      complaint_id: c.complaint_id,
      category: c.category,
      status: c.status,
      priority: c.priority,
      assigned_to: c.assigned_to || "Unassigned",
      hoursToDue: c.is_overdue ? -8 : Math.max(2, hrs - idx * 2),
      breachProbability: c.is_overdue ? 0.91 : Number(Math.max(0.48, 0.84 - idx * 0.08).toFixed(2)),
      riskTier: c.is_overdue ? "Critical" : idx === 0 ? "High" : "Medium",
      topRiskFactors: [
        c.is_overdue ? "Already past SLA working deadline" : `Within ${hrs}h SLA breach horizon`,
        `Priority ${c.priority} · ${c.upvote_count || 1} affected`,
      ],
    }));
    return { totalOpen: open.length, atRiskCount: queue.length, queue };
  };

  useEffect(() => {
    if (demoMode || !accessToken) {
      setAtRiskData(buildDemoAtRisk(horizonHours));
      return;
    }
    triageApi.getAtRisk(accessToken, horizonHours, 0.4).then(setAtRiskData).catch(() => {});
    triageApi.getClusters().then(setClusters).catch(() => {});
    triageApi.getRules(accessToken).then(setRules).catch(() => {});
    triageApi.evaluateModels(accessToken, horizonHours).then(setEvalReport).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoMode, accessToken, horizonHours]);

  const handleRunClustering = async () => {
    setBusy(true);
    try {
      if (demoMode || !accessToken) {
        const grouped = complaints.filter((c) => c.status !== "Resolved");
        const mockCluster = {
          cluster_id: "INC-001",
          title: `${grouped[0]?.category || "Hostel"} Incident (${grouped[0]?.campus_zone || "Hostel Block B"} · 2 tickets)`,
          category: grouped[0]?.category || "Hostel",
          campus_zone: grouped[0]?.campus_zone || "Hostel Block B",
          master_ticket_id: grouped[0]?.complaint_id || "C001",
          member_ticket_ids: grouped.slice(0, 2).map((c) => c.complaint_id),
          avg_similarity: 0.78,
          status: "Open",
        };
        setClusters([mockCluster]);
        onToast?.("Detected 1 Incident Cluster using embedding similarity (Demo).", "success");
        return;
      }
      const res = await triageApi.runClusters(accessToken, { similarityThreshold: 0.45 });
      setClusters(res.clusters || []);
      await onRefreshComplaints?.();
      onToast?.(`Detected ${res.clustersCount || 0} incident cluster(s).`, "success");
    } catch (err) {
      onToast?.(err.message || "Clustering failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handlePropagateCluster = async (clusterId) => {
    setBusy(true);
    try {
      if (demoMode || !accessToken) {
        setClusters((prev) =>
          prev.map((c) => (c.cluster_id === clusterId ? { ...c, status: propagateStatus } : c))
        );
        onToast?.(`Propagated "${propagateStatus}" to all tickets in ${clusterId} (Demo).`, "success");
        return;
      }
      const res = await triageApi.propagateCluster(accessToken, clusterId, {
        status: propagateStatus,
        feedback: propagateNote,
      });
      setClusters((prev) =>
        prev.map((c) => (c.cluster_id === clusterId ? res.cluster : c))
      );
      await onRefreshComplaints?.();
      onToast?.(
        `Propagated "${propagateStatus}" across ${res.updatedCount} ticket(s) in ${clusterId}.`,
        "success"
      );
    } catch (err) {
      onToast?.(err.message || "Cluster status propagation failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSmartAssign = async (complaintId) => {
    setBusy(true);
    try {
      if (demoMode || !accessToken) {
        setWhyAssigned({
          complaintId,
          officer: { name: "Vikram Menon (Hostel Manager)", openLoad: 2, maxCapacity: 12 },
          score: 89,
          explanation: {
            score: 89,
            summary: `Assigned ${complaintId} to Vikram Menon (score 89/100): matched hostel & plumbing skills, workload 2/12, on active shift.`,
            factors: [
              { factor: "Skill Match", weight: 35, points: 35, detail: "Matched hostel, water, plumbing" },
              { factor: "Department Alignment", weight: 20, points: 20, detail: "Aligned with Hostel & Residential" },
              { factor: "Workload & Capacity", weight: 25, points: 21, detail: "2/12 active tickets" },
              { factor: "Shift & Availability", weight: 20, points: 13, detail: "On active shift (7:00-21:00)" },
            ],
          },
        });
        onToast?.(`Smart auto-assigned ${complaintId} (Demo).`, "success");
        return;
      }
      const res = await triageApi.smartAssign(accessToken, { complaintId, apply: true });
      setWhyAssigned(res);
      await onRefreshComplaints?.();
      onToast?.(res.explanation?.summary || `Assigned ${complaintId}.`, "success");
    } catch (err) {
      onToast?.(err.message || "Smart auto-assignment failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRescoreAll = async () => {
    setBusy(true);
    try {
      if (demoMode || !accessToken) {
        setRescoreSummary({
          rescoredCount: complaints.filter((c) => c.status !== "Resolved").length,
          results: complaints.slice(0, 3).map((c) => ({
            complaint_id: c.complaint_id,
            previousScore: c.priority_score || 27,
            dynamicScore: Math.min(125, (c.priority_score || 27) + 14),
            dynamicPriority: "High",
          })),
        });
        onToast?.("Re-scored open complaints dynamically (Demo).", "success");
        return;
      }
      const res = await triageApi.rescore(accessToken, { apply: true });
      setRescoreSummary(res);
      await onRefreshComplaints?.();
      onToast?.(`Dynamically re-scored ${res.rescoredCount} open complaint(s).`, "success");
    } catch (err) {
      onToast?.(err.message || "Dynamic priority re-scoring failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const buildRulePayload = () => ({
    name: ruleForm.name.trim() || "Draft Triage Rule",
    description: ruleForm.description.trim(),
    matchMode: ruleForm.matchMode,
    conditions: [
      {
        field: ruleForm.field,
        operator: ruleForm.operator,
        value: ["upvote_count", "age_hours"].includes(ruleForm.field)
          ? Number(ruleForm.value) || 0
          : ruleForm.field === "is_emergency"
            ? ruleForm.value === "true" || ruleForm.value === true
            : ruleForm.value,
      },
    ],
    actions: {
      setPriority: ruleForm.setPriority || undefined,
      assignTo: ruleForm.assignTo || undefined,
      escalate: ruleForm.escalate,
    },
  });

  const handleSimulateRule = async (customRulePayload = null) => {
    setBusy(true);
    try {
      const payload = customRulePayload || buildRulePayload();
      if (demoMode || !accessToken) {
        const matches = complaints.filter((ticket) => {
          const conds = payload.conditions || [];
          return payload.matchMode === "ANY"
            ? conds.some((c) => evaluateDemoCondition(c, ticket))
            : conds.every((c) => evaluateDemoCondition(c, ticket));
        });
        setSimResult({
          ruleName: payload.name,
          totalEvaluated: complaints.length,
          matchedCount: matches.length,
          matchRatePercent: complaints.length
            ? Number(((matches.length / complaints.length) * 100).toFixed(1))
            : 0,
          matchedTickets: matches.slice(0, 10).map((t) => ({
            complaint_id: t.complaint_id,
            category: t.category,
            currentPriority: t.priority,
            currentAssignee: t.assigned_to,
            descriptionPreview: String(t.description || "").slice(0, 80),
          })),
        });
        return;
      }
      const result = await triageApi.simulateRule(accessToken, payload);
      setSimResult(result);
    } catch (err) {
      onToast?.(err.message || "Rule simulation failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRule = async (e) => {
    e.preventDefault();
    if (!ruleForm.name.trim()) {
      onToast?.("Please enter a rule name.", "error");
      return;
    }
    setBusy(true);
    try {
      const payload = buildRulePayload();
      if (demoMode || !accessToken) {
        const created = {
          rule_id: `RULE-${Date.now().toString(36).toUpperCase()}`,
          enabled: true,
          priorityOrder: rules.length + 1,
          ...payload,
        };
        setRules((prev) => [...prev, created]);
        setRuleForm((prev) => ({ ...prev, name: "", description: "" }));
        onToast?.(`Saved rule "${created.name}" (Demo).`, "success");
        return;
      }
      const created = await triageApi.createRule(accessToken, payload);
      setRules((prev) => [...prev, created]);
      setRuleForm((prev) => ({ ...prev, name: "", description: "" }));
      onToast?.(`Created triage rule "${created.name}".`, "success");
    } catch (err) {
      onToast?.(err.message || "Could not save rule.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshEval = async () => {
    setBusy(true);
    try {
      if (demoMode || !accessToken) {
        setEvalReport({
          evaluatedAt: new Date().toISOString(),
          totalHistoricalTickets: complaints.length,
          slaBreachModel: {
            precision: 0.86,
            recall: 0.81,
            f1Score: 0.834,
            accuracy: 0.857,
            brierScore: 0.112,
            confusionMatrix: { tp: 6, fp: 1, tn: 6, fn: 1 },
            sampleSize: Math.max(7, complaints.length),
            modelSource: "calibrated_prior",
          },
          categoryClassifier: {
            accuracy: 0.857,
            macroPrecision: 0.84,
            macroRecall: 0.82,
            macroF1: 0.83,
            sampleSize: complaints.length,
            perCategory: CATEGORIES.slice(0, 4).map((cat) => ({
              category: cat,
              support: 2,
              precision: 0.85,
              recall: 0.85,
              f1Score: 0.85,
            })),
          },
          incidentClustering: {
            clustersDetected: clusters.length || 1,
            clusteredTicketCount: 3,
            avgIntraClusterSimilarity: 0.78,
            deduplicationRatio: 0.667,
          },
        });
        return;
      }
      const report = await triageApi.evaluateModels(accessToken, horizonHours);
      setEvalReport(report);
    } catch (err) {
      onToast?.(err.message || "Model evaluation failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="triage-hub" aria-label="Advanced Smart Triage Console">
      <div className="view-tabs view-tabs-wrap" role="tablist" aria-label="Triage sections">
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

      {/* 1. AT-RISK SLA QUEUE & DYNAMIC PRIORITY RE-SCORE */}
      {subtab === "at-risk" && (
        <div className="analytics-card" style={{ marginTop: "12px" }}>
          <div className="suggest-reply-bar">
            <div>
              <h2>At-Risk SLA Queue &amp; Smart Auto-Assignment</h2>
              <p className="cell-sub">
                Logistic-regression SLA breach forecast for the next {horizonHours}h ({atRiskData.atRiskCount} of{" "}
                {atRiskData.totalOpen} open tickets flagged).
              </p>
            </div>
            <div className="suggest-reply-controls">
              <label className="checkbox-inline">
                <span className="cell-sub">Horizon</span>
                <select
                  aria-label="SLA prediction horizon"
                  className="inline-select"
                  value={horizonHours}
                  onChange={(e) => setHorizonHours(Number(e.target.value))}
                >
                  <option value={6}>Next 6h</option>
                  <option value={12}>Next 12h</option>
                  <option value={24}>Next 24h</option>
                  <option value={48}>Next 48h</option>
                </select>
              </label>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleRescoreAll}
                disabled={busy}
              >
                Dynamic Re-Score All
              </button>
            </div>
          </div>

          {whyAssigned && (
            <div className="why-assigned-box" style={{ marginTop: "10px" }}>
              <strong>Why Assigned ({whyAssigned.complaintId || "Preview"}):</strong>
              <p style={{ margin: "4px 0" }}>{whyAssigned.explanation?.summary}</p>
              <div className="chat-citations">
                {(whyAssigned.explanation?.factors || []).map((f) => (
                  <span key={f.factor} className="meta-chip" title={f.detail}>
                    {f.factor}: {f.points}/{f.weight}
                  </span>
                ))}
              </div>
            </div>
          )}

          {rescoreSummary && (
            <div className="bulletin-card" style={{ marginTop: "10px" }}>
              <strong>Dynamic Priority Re-Scoring Complete:</strong> Updated {rescoreSummary.rescoredCount} ticket(s)
              using sentiment, repeat volume, category severity, reporter history, safety keywords &amp; age.
            </div>
          )}

          <div className="bulletin-list" style={{ marginTop: "12px" }}>
            {atRiskData.queue.length === 0 ? (
              <p className="cell-sub">No open complaints predicted to breach SLA within {horizonHours} hours.</p>
            ) : (
              atRiskData.queue.map((item) => (
                <article key={item.complaint_id} className="bulletin-card">
                  <div className="bulletin-top">
                    <div>
                      <strong>{item.complaint_id}</strong> · {item.category} ({item.status})
                      <span className="meta-chip sla-risk-chip" style={{ marginLeft: "6px" }}>
                        {item.riskTier} Risk ({Math.round(item.breachProbability * 100)}%)
                      </span>
                    </div>
                    <div className="suggest-reply-controls">
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() => handleSmartAssign(item.complaint_id)}
                        disabled={busy}
                      >
                        Smart Auto-Assign
                      </button>
                      {onOpenTicket && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => onOpenTicket(item.complaint_id)}
                        >
                          Inspect
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="cell-sub" style={{ margin: "4px 0 0" }}>
                    Assignee: {item.assigned_to || "Unassigned"} ·{" "}
                    {item.hoursToDue <= 0
                      ? `Overdue ${Math.abs(Math.round(item.hoursToDue))}h`
                      : `${Math.round(item.hoursToDue)}h left`}{" "}
                    · Drivers: {(item.topRiskFactors || []).join(" · ")}
                  </p>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* 2. EMBEDDING INCIDENT CLUSTERS */}
      {subtab === "clusters" && (
        <div className="analytics-card" style={{ marginTop: "12px" }}>
          <div className="suggest-reply-bar">
            <div>
              <h2>Incident Clusters (Embedding Near-Duplicate Grouping)</h2>
              <p className="cell-sub">
                Groups related complaints into a single Master Ticket for bulk status &amp; resolution propagation.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleRunClustering}
              disabled={busy}
            >
              {busy ? "Clustering..." : "Run Embedding Clustering"}
            </button>
          </div>

          <div className="form-grid-2" style={{ marginTop: "10px" }}>
            <label className="form-field">
              <span className="form-label">Bulk Propagation Target Status</span>
              <select
                className="form-input form-input-sm"
                value={propagateStatus}
                onChange={(e) => setPropagateStatus(e.target.value)}
              >
                <option value="In Progress">In Progress</option>
                <option value="Escalated">Escalated</option>
                <option value="Resolved">Resolved</option>
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Shared Cluster Resolution / Action Note</span>
              <input
                type="text"
                className="form-input form-input-sm"
                placeholder="e.g. Main water pipeline valve replaced across Block B"
                value={propagateNote}
                onChange={(e) => setPropagateNote(e.target.value)}
              />
            </label>
          </div>

          <div className="bulletin-list" style={{ marginTop: "12px" }}>
            {clusters.length === 0 ? (
              <p className="cell-sub">
                No active incident clusters yet. Click &ldquo;Run Embedding Clustering&rdquo; to scan open tickets.
              </p>
            ) : (
              clusters.map((cluster) => (
                <article key={cluster.cluster_id} className="bulletin-card">
                  <div className="bulletin-top">
                    <strong>
                      {cluster.cluster_id} · {cluster.title}
                    </strong>
                    <span className="meta-chip">
                      Master: {cluster.master_ticket_id} · {Math.round((cluster.avg_similarity || 0) * 100)}% match
                    </span>
                  </div>
                  <p className="cell-sub" style={{ margin: "4px 0" }}>
                    Zone: {cluster.campus_zone} · Status: <strong>{cluster.status}</strong> · Members:{" "}
                    {(cluster.member_ticket_ids || []).join(", ")}
                  </p>
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() => handlePropagateCluster(cluster.cluster_id)}
                    disabled={busy}
                  >
                    Propagate &ldquo;{propagateStatus}&rdquo; to {(cluster.member_ticket_ids || []).length} Tickets
                  </button>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. NO-CODE IF-THEN TRIAGE RULES + SIMULATION */}
      {subtab === "rules" && (
        <div className="governance-grid-2" style={{ marginTop: "12px" }}>
          <div className="analytics-card">
            <h2>Active IF-THEN Routing Rules ({rules.length})</h2>
            <div className="bulletin-list">
              {rules.map((r) => (
                <article key={r.rule_id} className="bulletin-card">
                  <div className="bulletin-top">
                    <strong>
                      {r.rule_id} · {r.name}
                    </strong>
                    <span className="meta-chip">{r.enabled ? "Active" : "Paused"}</span>
                  </div>
                  <p className="cell-sub" style={{ margin: "4px 0" }}>
                    IF ({r.matchMode}):{" "}
                    {(r.conditions || []).map((c) => `${c.field} ${c.operator} "${c.value}"`).join(" & ")}
                  </p>
                  <p className="cell-sub" style={{ margin: "0 0 6px" }}>
                    THEN:{" "}
                    {[
                      r.actions?.setPriority ? `Priority=${r.actions.setPriority}` : "",
                      r.actions?.assignTo ? `Assign=${r.actions.assignTo}` : "",
                      r.actions?.escalate ? "Auto-Escalate" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {canManageRules && (
                    <div className="suggest-reply-controls">
                      <button
                        type="button"
                        className="btn btn-xs btn-secondary"
                        onClick={() =>
                          handleSimulateRule({
                            ruleId: r.rule_id,
                            name: r.name,
                            matchMode: r.matchMode,
                            conditions: r.conditions,
                            actions: r.actions,
                          })
                        }
                      >
                        Test Simulate
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        onClick={async () => {
                          if (demoMode || !accessToken) {
                            setRules((prev) =>
                              prev.map((item) =>
                                item.rule_id === r.rule_id ? { ...item, enabled: !item.enabled } : item
                              )
                            );
                            return;
                          }
                          const updated = await triageApi
                            .updateRule(accessToken, r.rule_id, { enabled: !r.enabled })
                            .catch(() => null);
                          if (updated) {
                            setRules((prev) => prev.map((item) => (item.rule_id === r.rule_id ? updated : item)));
                          }
                        }}
                      >
                        {r.enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        onClick={async () => {
                          if (demoMode || !accessToken) {
                            setRules((prev) => prev.filter((item) => item.rule_id !== r.rule_id));
                            return;
                          }
                          await triageApi.deleteRule(accessToken, r.rule_id).catch(() => {});
                          setRules((prev) => prev.filter((item) => item.rule_id !== r.rule_id));
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>

          <div className="analytics-card">
            <h2>No-Code Rule Builder &amp; Historical Simulator</h2>
            {canManageRules ? (
              <form className="dialog-form" onSubmit={handleCreateRule}>
                <label className="form-field">
                  <span className="form-label">Rule Name</span>
                  <input
                    type="text"
                    className="form-input form-input-sm"
                    placeholder="e.g. Hostel Water Burst Fast-Track"
                    value={ruleForm.name}
                    onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  />
                </label>

                <div className="form-grid-2">
                  <label className="form-field">
                    <span className="form-label">IF Field</span>
                    <select
                      className="form-input form-input-sm"
                      value={ruleForm.field}
                      onChange={(e) => setRuleForm({ ...ruleForm, field: e.target.value })}
                    >
                      {CONDITION_FIELDS.map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span className="form-label">Operator</span>
                    <select
                      className="form-input form-input-sm"
                      value={ruleForm.operator}
                      onChange={(e) => setRuleForm({ ...ruleForm, operator: e.target.value })}
                    >
                      {CONDITION_OPERATORS.map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="form-field">
                  <span className="form-label">Condition Value</span>
                  <input
                    type="text"
                    className="form-input form-input-sm"
                    value={ruleForm.value}
                    onChange={(e) => setRuleForm({ ...ruleForm, value: e.target.value })}
                    placeholder="e.g. Hostel or wifi or 3"
                  />
                </label>

                <div className="form-grid-2">
                  <label className="form-field">
                    <span className="form-label">THEN Set Priority</span>
                    <select
                      className="form-input form-input-sm"
                      value={ruleForm.setPriority}
                      onChange={(e) => setRuleForm({ ...ruleForm, setPriority: e.target.value })}
                    >
                      <option value="">Keep unchanged</option>
                      {PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span className="form-label">THEN Assign Officer</span>
                    <select
                      className="form-input form-input-sm"
                      value={ruleForm.assignTo}
                      onChange={(e) => setRuleForm({ ...ruleForm, assignTo: e.target.value })}
                    >
                      <option value="">Auto-select</option>
                      {ASSIGNEES.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={ruleForm.escalate}
                    onChange={(e) => setRuleForm({ ...ruleForm, escalate: e.target.checked })}
                  />
                  <span>Auto-escalate matched complaints</span>
                </label>

                <div className="admin-actions-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => handleSimulateRule()}
                    disabled={busy}
                  >
                    Test Simulate Against History
                  </button>
                  <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
                    Save Triage Rule
                  </button>
                </div>
              </form>
            ) : (
              <p className="cell-sub">Only HODs and Administrators can create or edit Triage Rules.</p>
            )}

            {simResult && (
              <div className="why-assigned-box" style={{ marginTop: "12px" }} role="status">
                <strong>
                  Simulation Result ({simResult.ruleName}): {simResult.matchedCount} / {simResult.totalEvaluated}{" "}
                  tickets matched ({simResult.matchRatePercent}%)
                </strong>
                {simResult.matchedTickets?.length > 0 && (
                  <ul style={{ margin: "6px 0 0", paddingLeft: "18px", fontSize: "0.82rem" }}>
                    {simResult.matchedTickets.slice(0, 5).map((t) => (
                      <li key={t.complaint_id}>
                        <strong>{t.complaint_id}</strong> ({t.category} · {t.currentPriority}) —{" "}
                        {t.descriptionPreview}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. MODEL EVALUATION DASHBOARD */}
      {subtab === "eval" && (
        <div className="analytics-card" style={{ marginTop: "12px" }}>
          <div className="suggest-reply-bar">
            <div>
              <h2>Triage Model Evaluation (Historical Precision &amp; Recall)</h2>
              <p className="cell-sub">
                Evaluates SLA Breach Logistic Regression, NLP Category Classifier &amp; Embedding Clustering on
                historical database complaints.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleRefreshEval}
              disabled={busy}
            >
              {busy ? "Evaluating..." : "Run Evaluation"}
            </button>
          </div>

          {!evalReport ? (
            <p className="cell-sub" style={{ marginTop: "10px" }}>
              Click &ldquo;Run Evaluation&rdquo; to compute precision, recall, F1 &amp; confusion matrix metrics.
            </p>
          ) : (
            <div className="governance-grid-2" style={{ marginTop: "12px" }}>
              <div className="bulletin-card">
                <strong>SLA Breach Predictor ({evalReport.slaBreachModel.modelSource})</strong>
                <p className="cell-sub" style={{ margin: "6px 0" }}>
                  Precision: <strong>{(evalReport.slaBreachModel.precision * 100).toFixed(1)}%</strong> · Recall:{" "}
                  <strong>{(evalReport.slaBreachModel.recall * 100).toFixed(1)}%</strong> · F1:{" "}
                  <strong>{(evalReport.slaBreachModel.f1Score * 100).toFixed(1)}%</strong> · Accuracy:{" "}
                  <strong>{(evalReport.slaBreachModel.accuracy * 100).toFixed(1)}%</strong>
                </p>
                <p className="cell-sub" style={{ margin: 0 }}>
                  Confusion Matrix — TP: {evalReport.slaBreachModel.confusionMatrix.tp} | FP:{" "}
                  {evalReport.slaBreachModel.confusionMatrix.fp} | TN:{" "}
                  {evalReport.slaBreachModel.confusionMatrix.tn} | FN:{" "}
                  {evalReport.slaBreachModel.confusionMatrix.fn} · Brier:{" "}
                  {evalReport.slaBreachModel.brierScore}
                </p>
              </div>

              <div className="bulletin-card">
                <strong>NLP Category Classifier &amp; Clustering</strong>
                <p className="cell-sub" style={{ margin: "6px 0" }}>
                  Macro Precision: <strong>{(evalReport.categoryClassifier.macroPrecision * 100).toFixed(1)}%</strong>{" "}
                  · Macro Recall: <strong>{(evalReport.categoryClassifier.macroRecall * 100).toFixed(1)}%</strong> ·
                  Accuracy: <strong>{(evalReport.categoryClassifier.accuracy * 100).toFixed(1)}%</strong>
                </p>
                <p className="cell-sub" style={{ margin: 0 }}>
                  Clusters Detected: <strong>{evalReport.incidentClustering.clustersDetected}</strong> · Avg
                  Similarity: <strong>{Math.round(evalReport.incidentClustering.avgIntraClusterSimilarity * 100)}%</strong>{" "}
                  · Deduplication Ratio:{" "}
                  <strong>{Math.round(evalReport.incidentClustering.deduplicationRatio * 100)}%</strong>
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
