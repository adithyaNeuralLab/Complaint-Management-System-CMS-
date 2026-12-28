import { useEffect, useId, useState } from "react";
import {
  API_BASE_URL,
  ASSIGNEES,
  PRIORITIES,
  STATUSES,
  analyzeLocalSentiment,
  getSlaStatusInfo,
  summarizeLocalThread,
  translateLocalText,
} from "../constants/complaints.js";
import { feedbackApi, governanceApi, triageApi } from "../services/apiClient.js";
import {
  IconClock,
  IconClose,
  IconLock,
  IconPaperclip,
  IconPriority,
  IconRotateCcw,
  IconStar,
  IconStatus,
  IconThumbsUp,
} from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";
import { LiveTicketThread } from "./LiveTicketThread.jsx";
import { QrCodeBadge } from "./QrCodeBadge.jsx";

function DetailBody({
  titleId,
  complaint,
  currentUser,
  demoMode,
  onClose,
  onUpdateFields,
  onOpenResolve,
  onAddComment,
  onSubmitSurvey,
  onReopen,
  onUpvote,
  onApprovalAction,
  accessToken,
  onReplaceComplaint,
  onToast,
}) {
  const [externalDraft, setExternalDraft] = useState("");
  const [suggestingReply, setSuggestingReply] = useState(false);
  const [replyTone, setReplyTone] = useState("empathetic");
  const [replyCitations, setReplyCitations] = useState([]);
  const [conflictState, setConflictState] = useState(null);
  const [smartAssigning, setSmartAssigning] = useState(false);
  const [assignmentExplain, setAssignmentExplain] = useState(
    complaint.assignment_explanation?.summary ? complaint.assignment_explanation : null
  );

  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [aiSummaryText, setAiSummaryText] = useState(complaint.ai_summary || "");
  const [translatedNote, setTranslatedNote] = useState("");
  const [subtaskTitle, setSubtaskTitle] = useState("");

  const [surveyState, setSurveyState] = useState({
    overall: complaint.survey?.overall || complaint.rating || 5,
    speed: complaint.survey?.speed || complaint.rating || 5,
    quality: complaint.survey?.quality || complaint.rating || 5,
    courtesy: complaint.survey?.courtesy || complaint.rating || 5,
    nps: typeof complaint.survey?.nps === "number" ? complaint.survey.nps : 9,
    comment: complaint.survey?.comment || "",
  });
  const [categoryQuestions, setCategoryQuestions] = useState([]);
  const [categoryAnswers, setCategoryAnswers] = useState({});

  useEffect(() => {
    if (complaint.status !== "Resolved" || demoMode) return;
    let mounted = true;
    feedbackApi
      .getSurveyTemplates()
      .then((res) => {
        if (!mounted || !res?.templates) return;
        const list = res.templates[complaint.category] || res.templates.Default || [];
        setCategoryQuestions(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [complaint.category, complaint.status, demoMode]);

  const canManage = Boolean(
    currentUser &&
      ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(currentUser.role)
  );
  const canApprove = Boolean(
    currentUser && ["HOD", "Administrator", "Super Administrator"].includes(currentUser.role)
  );

  const sentiment = complaint.sentiment?.label
    ? complaint.sentiment
    : analyzeLocalSentiment(complaint.description);
  const priorityClass = `badge-priority-${(complaint.priority || "Medium").toLowerCase()}`;
  const statusSlug = (complaint.status || "Pending").toLowerCase().replace(/\s+/g, "-");
  const statusClass = `badge-status-${statusSlug}`;
  const sla = getSlaStatusInfo(complaint);

  const trackUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?ticket=${encodeURIComponent(complaint.complaint_id)}`
      : complaint.complaint_id;

  const handleOptimisticUpdate = async (fields) => {
    const res = await onUpdateFields(complaint.complaint_id, {
      ...fields,
      expected_version: complaint.version || 1,
    });
    if (res && res.conflict && res.serverState) {
      setConflictState({
        pendingFields: fields,
        serverState: res.serverState,
        message:
          res.error?.message ||
          "Another officer updated this ticket while you were editing.",
      });
    } else if (res?.ok !== false) {
      setConflictState(null);
    }
  };

  const handleSmartAssign = async () => {
    if (smartAssigning) return;
    setSmartAssigning(true);
    try {
      if (demoMode || !accessToken) {
        const mockExplain = {
          score: 88,
          summary: `Assigned to ${complaint.assigned_to || "Department Coordinator"} (score 88/100): matched ${complaint.category} skills, workload headroom 75%, on active shift.`,
          factors: [
            { factor: "Skill Match", weight: 35, points: 32, detail: `Matched ${complaint.category} keywords` },
            { factor: "Department Alignment", weight: 20, points: 20, detail: `Aligned with ${complaint.department || complaint.category}` },
            { factor: "Workload & Capacity", weight: 25, points: 18, detail: "3/12 active tickets (75% headroom)" },
            { factor: "Shift & Availability", weight: 20, points: 18, detail: "On active campus shift" },
          ],
          candidatesEvaluated: 4,
          assignedAt: new Date().toISOString(),
        };
        setAssignmentExplain(mockExplain);
        onToast?.("Smart skill-aware assignment evaluated (Demo).", "info");
        return;
      }
      const res = await triageApi.smartAssign(accessToken, {
        complaintId: complaint.complaint_id,
        apply: true,
      });
      setAssignmentExplain(res.explanation || null);
      if (res.officer?.name) {
        onReplaceComplaint?.({
          ...complaint,
          assigned_to: res.officer.name,
          assigned_user_email: res.officer.email,
          assignment_explanation: res.explanation,
        });
      }
      onToast?.(res.explanation?.summary || `Assigned to ${res.officer?.name}.`, "success");
    } catch (err) {
      onToast?.(err.message || "Smart assignment failed.", "error");
    } finally {
      setSmartAssigning(false);
    }
  };

  const handleSuggestReply = async () => {
    if (suggestingReply) return;
    setSuggestingReply(true);
    try {
      const buildLocalDraft = () => {
        const firstName =
          complaint.is_anonymous || !complaint.student_name
            ? "Student"
            : complaint.student_name.split(" ")[0];
        const slaHours =
          complaint.priority === "High" ? 24 : complaint.priority === "Low" ? 120 : 72;
        const opener =
          replyTone === "formal"
            ? `Dear ${firstName}, thank you for formally reporting ${complaint.complaint_id} (${complaint.category}).`
            : replyTone === "concise"
              ? `Hi ${firstName}, we have logged ${complaint.complaint_id} (${complaint.category}).`
              : `Dear ${firstName}, thank you for raising ${complaint.complaint_id} (${complaint.category})—we understand the inconvenience this causes.`;
        return `${opener} Our team is reviewing your request under our ${slaHours}-hour working-day SLA policy [POL-SLA-001] and will update you promptly once corrective action is completed.`;
      };

      if (demoMode || !accessToken) {
        setExternalDraft(buildLocalDraft());
        setReplyCitations([{ sourceId: "POL-SLA-001", title: "Campus Grievance SLA Policy" }]);
        onToast?.("Drafted policy-aligned reply. Review and edit before posting.", "info");
        return;
      }

      const data = await governanceApi
        .suggestReply(accessToken, {
          complaintId: complaint.complaint_id,
          category: complaint.category,
          description: complaint.description,
          status: complaint.status,
          priority: complaint.priority,
          studentName: complaint.is_anonymous ? "Student" : complaint.student_name,
          tone: replyTone,
        })
        .catch(() => ({
          suggestedReply: buildLocalDraft(),
          citations: [{ sourceId: "POL-SLA-001", title: "Campus Grievance SLA Policy" }],
        }));

      setExternalDraft(data.suggestedReply || buildLocalDraft());
      setReplyCitations(Array.isArray(data.citations) ? data.citations : []);
      onToast?.("AI reply draft ready — edit freely before posting.", "info");
    } finally {
      setSuggestingReply(false);
    }
  };

  return (
    <div className="dialog-surface detail-dialog-surface">
      <div className="dialog-header">
        <div className="detail-header-badges">
          <span className="detail-id-chip">{complaint.complaint_id}</span>
          {complaint.tracking_token && (
            <span className="meta-chip">{complaint.tracking_token}</span>
          )}
          <span className={`badge ${statusClass}`}>
            <IconStatus status={complaint.status} />
            <span>{complaint.status}</span>
          </span>
          <span className={`badge ${priorityClass}`}>
            <IconPriority priority={complaint.priority} />
            <span>{complaint.priority} ({complaint.priority_score || 27}/125)</span>
          </span>
          <span className={`badge ${sla.overdue ? "badge-priority-high" : "badge-status-resolved"}`}>
            <IconClock size={12} />
            <span>{sla.label}</span>
          </span>
          {complaint.is_anonymous && (
            <span className="meta-chip">
              <IconLock size={12} /> Anonymous
            </span>
          )}
          {complaint.is_confidential && (
            <span className="meta-chip">
              <IconLock size={12} /> Confidential
            </span>
          )}
          {complaint.is_emergency && (
            <span className="badge badge-priority-high">EMERGENCY SOS</span>
          )}
          <span className="meta-chip">
            Tone: {sentiment.label} ({sentiment.frustrationLevel}%)
          </span>
        </div>

        <button
          type="button"
          className="dialog-close-btn"
          onClick={onClose}
          aria-label="Close complaint details"
        >
          <IconClose size={18} />
        </button>
      </div>

      <div className="detail-hero-row">
        <div>
          <h1 id={titleId} className="detail-heading">
            {complaint.category} Complaint · {complaint.student_name}
          </h1>
          <p className="cell-sub">
            Department: {complaint.department || "General"} · Zone: {complaint.campus_zone || "Campus"}
          </p>
          <div className="detail-quick-actions">
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => onUpvote(complaint.complaint_id)}
            >
              <IconThumbsUp size={13} />
              <span>Affected / Upvote ({complaint.upvote_count || 1})</span>
            </button>

            {complaint.status === "Resolved" && (
              <button
                type="button"
                className="btn btn-xs btn-escalate"
                onClick={() => setReopenOpen((v) => !v)}
              >
                <IconRotateCcw size={13} />
                <span>Reopen Ticket</span>
              </button>
            )}
          </div>
        </div>

        <div className="detail-qr-wrap">
          <QrCodeBadge value={trackUrl} size={86} label={`QR code for ${complaint.complaint_id}`} />
          <span className="cell-sub">QR Track</span>
        </div>
      </div>

      {reopenOpen && (
        <form
          className="reopen-box"
          onSubmit={(e) => {
            e.preventDefault();
            if (reopenReason.trim().length < 5) return;
            onReopen(complaint.complaint_id, reopenReason.trim());
            setReopenOpen(false);
            setReopenReason("");
          }}
        >
          <label className="form-label">Reason for reopening resolved ticket:</label>
          <div className="comment-submit-row">
            <input
              type="text"
              className="form-input form-input-sm"
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Explain why the issue is not yet resolved..."
              minLength={5}
              required
            />
            <button type="submit" className="btn btn-sm btn-danger">Confirm Reopen</button>
          </div>
        </form>
      )}

      <div className="detail-meta-grid">
        <div className="detail-meta-item">
          <span className="detail-meta-label">Reporter ID</span>
          <span>{complaint.student_id || "—"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Location</span>
          <span>{complaint.location || "—"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Submitted</span>
          <span>{complaint.date_submitted || "—"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">SLA Deadline</span>
          <span>{complaint.sla_due_at ? complaint.sla_due_at.slice(0, 16).replace("T", " ") : `${complaint.sla_hours || 72}h`}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Resolution Date</span>
          <span>{complaint.resolution_date || "Pending"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Assigned To</span>
          <select
            aria-label="Assigned handler"
            className="inline-select"
            disabled={!canManage}
            value={complaint.assigned_to || ""}
            onChange={(e) =>
              onUpdateFields(complaint.complaint_id, { assigned_to: e.target.value })
            }
          >
            {ASSIGNEES.map((person) => (
              <option key={person} value={person}>{person}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="detail-section">
        <h2 className="detail-section-title">Description</h2>
        <p className="detail-description-box">{complaint.description}</p>
      </div>

      {/* AI Summary & Multilingual Translation */}
      <div className="detail-section ai-assist-box">
        <div className="ai-assist-top">
          <strong>AI Executive Summary &amp; Multilingual Translation</strong>
          <div className="admin-actions-row">
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={async () => {
                if (demoMode) {
                  setAiSummaryText(summarizeLocalThread(complaint));
                  return;
                }
                const out = await governanceApi
                  .aiSummary(complaint.complaint_id)
                  .catch(() => ({ ai_summary: summarizeLocalThread(complaint) }));
                setAiSummaryText(out.ai_summary || summarizeLocalThread(complaint));
              }}
            >
              Generate Summary
            </button>
            {["kn", "hi", "ta"].map((lng) => (
              <button
                key={lng}
                type="button"
                className="btn btn-xs btn-secondary"
                onClick={async () => {
                  if (demoMode) {
                    setTranslatedNote(
                      translateLocalText(complaint.description, lng).translatedText
                    );
                    return;
                  }
                  const out = await governanceApi
                    .translate(complaint.description, lng)
                    .catch(() => translateLocalText(complaint.description, lng));
                  setTranslatedNote(`[${lng.toUpperCase()}] ${out.translatedText || ""}`);
                }}
              >
                {lng.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <p className="ai-assist-detail">
          {aiSummaryText || summarizeLocalThread(complaint)}
        </p>
        {translatedNote && (
          <p className="cell-sub" style={{ marginTop: "6px" }}>
            <strong>Translation:</strong> {translatedNote}
          </p>
        )}
      </div>

      {/* Department Subtasks, Digital E-Signature & Parent Consent */}
      <div className="detail-section">
        <h2 className="detail-section-title">
          Department Subtasks, E-Signature &amp; Guardian Consent
        </h2>
        {(complaint.subtasks || []).length > 0 && (
          <div className="bulletin-list" style={{ marginBottom: "8px" }}>
            {complaint.subtasks.map((st, idx) => (
              <div key={st._id || idx} className="dup-item">
                <span>
                  <strong>{st.title}</strong> · {st.assignee || "Staff"} ({st.status})
                </span>
                {canManage && st.status !== "Done" && (
                  <button
                    type="button"
                    className="btn btn-xs btn-resolve"
                    onClick={async () => {
                      if (demoMode) {
                        const updated = {
                          ...complaint,
                          subtasks: complaint.subtasks.map((x, xi) =>
                            xi === idx ? { ...x, status: "Done" } : x
                          ),
                        };
                        onReplaceComplaint?.(updated);
                        return;
                      }
                      const updated = await governanceApi
                        .updateSubtask(accessToken, complaint.complaint_id, st._id, "Done")
                        .catch(() => null);
                      if (updated) onReplaceComplaint?.(updated);
                    }}
                  >
                    Mark Done
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="admin-actions-row">
          {canManage && (
            <>
              <input
                type="text"
                className="form-input form-input-sm"
                placeholder="New subtask (e.g. Inspect wiring)"
                value={subtaskTitle}
                onChange={(e) => setSubtaskTitle(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-xs btn-secondary"
                onClick={async () => {
                  if (!subtaskTitle.trim()) return;
                  if (demoMode) {
                    const updated = {
                      ...complaint,
                      subtasks: [
                        ...(complaint.subtasks || []),
                        {
                          _id: `st-${Date.now()}`,
                          title: subtaskTitle.trim(),
                          assignee: complaint.assigned_to || "Staff",
                          status: "Pending",
                        },
                      ],
                    };
                    onReplaceComplaint?.(updated);
                    setSubtaskTitle("");
                    return;
                  }
                  const updated = await governanceApi
                    .addSubtask(accessToken, complaint.complaint_id, subtaskTitle.trim(), complaint.assigned_to)
                    .catch(() => null);
                  if (updated) {
                    onReplaceComplaint?.(updated);
                    setSubtaskTitle("");
                  }
                }}
              >
                Add Subtask
              </button>
            </>
          )}

          {canApprove && (
            <button
              type="button"
              className="btn btn-xs btn-primary"
              onClick={async () => {
                if (demoMode) {
                  onReplaceComplaint?.({
                    ...complaint,
                    e_signature: {
                      signedBy: currentUser?.name || "HOD",
                      role: currentUser?.role || "HOD",
                      signedAt: new Date().toISOString(),
                      signatureHash: "ESIG-DEMO92F4",
                      statement: "Authorized for closure & budget release",
                    },
                  });
                  onToast?.("Applied Digital E-Signature.");
                  return;
                }
                const updated = await governanceApi
                  .eSignComplaint(accessToken, complaint.complaint_id, "Authorized for grievance resolution")
                  .catch(() => null);
                if (updated) {
                  onReplaceComplaint?.(updated);
                  onToast?.("Digital E-Signature recorded.");
                }
              }}
            >
              {complaint.e_signature?.signatureHash
                ? `E-Signed (${complaint.e_signature.signatureHash})`
                : "Apply Digital E-Signature"}
            </button>
          )}

          {currentUser && (
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={async () => {
                if (demoMode) {
                  const code = complaint.parent_consent_enabled ? "" : "PAR-7D21";
                  onReplaceComplaint?.({
                    ...complaint,
                    parent_consent_enabled: !complaint.parent_consent_enabled,
                    parent_access_code: code,
                  });
                  onToast?.(code ? `Parent Consent Code: ${code}` : "Parent Consent revoked.");
                  return;
                }
                const out = await governanceApi
                  .parentConsent(accessToken, complaint.complaint_id, !complaint.parent_consent_enabled)
                  .catch(() => null);
                if (out) {
                  onReplaceComplaint?.({ ...complaint, ...out });
                  onToast?.(
                    out.parent_access_code
                      ? `Parent Consent Code: ${out.parent_access_code}`
                      : "Parent Consent revoked."
                  );
                }
              }}
            >
              {complaint.parent_consent_enabled
                ? `Guardian Code: ${complaint.parent_access_code} (Disable)`
                : "Issue Parent Consent Code"}
            </button>
          )}
        </div>
      </div>

      {complaint.attachments && complaint.attachments.length > 0 && (
        <div className="detail-section">
          <h2 className="detail-section-title">
            <IconPaperclip size={14} /> Attachments ({complaint.attachments.length})
          </h2>
          <div className="attachments-gallery">
            {complaint.attachments.map((att, idx) => {
              const rawUrl = String(att.url || "").trim();
              const isSafeHref = /^(\/uploads\/|blob:|https?:\/\/)/i.test(rawUrl);
              const fullUrl = !isSafeHref
                ? "#"
                : rawUrl.startsWith("blob:") || rawUrl.startsWith("http")
                ? rawUrl
                : demoMode
                ? rawUrl
                : `${API_BASE_URL}${rawUrl}`;
              const isImage = att.mimeType?.startsWith("image/") && isSafeHref;
              return (
                <a
                  key={idx}
                  href={fullUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="attachment-card"
                >
                  {isImage && <img src={fullUrl} alt={att.originalName} className="attachment-thumb" loading="lazy" decoding="async" />}
                  <span>{att.originalName}</span>
                  {(att.version || att.sha256) && (
                    <span className="cell-sub">
                      v{att.version || 1} {att.sha256 ? `· ${att.sha256.slice(0, 8)}` : ""}
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        </div>
      )}

      {complaint.feedback && (
        <div className="detail-section">
          <h2 className="detail-section-title">Resolution / Staff Notes</h2>
          <p className="detail-feedback-box">{complaint.feedback}</p>
        </div>
      )}

      {/* Concurrent Officer Edit Conflict Banner */}
      {conflictState && (
        <div className="conflict-alert-banner" role="alert">
          <div>
            <strong>Concurrent Edit Conflict Detected</strong>
            <p className="cell-sub" style={{ margin: "2px 0 0" }}>
              {conflictState.message} Latest server status:{" "}
              <strong>{conflictState.serverState?.status}</strong> · Priority:{" "}
              <strong>{conflictState.serverState?.priority}</strong> (v
              {conflictState.serverState?.version || 1}).
            </p>
          </div>
          <div className="notif-inline-actions">
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => {
                if (conflictState.serverState) {
                  onReplaceComplaint?.(conflictState.serverState);
                }
                setConflictState(null);
                onToast?.("Reloaded latest server version.", "info");
              }}
            >
              Reload Latest
            </button>
            {conflictState.pendingFields && (
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={async () => {
                  const res = await onUpdateFields(complaint.complaint_id, {
                    ...conflictState.pendingFields,
                    expected_version: conflictState.serverState?.version,
                  });
                  if (res?.ok !== false) setConflictState(null);
                }}
              >
                Overwrite with My Changes
              </button>
            )}
          </div>
        </div>
      )}

      {/* Approval & Workflow Controls */}
      {canManage && (
        <div className="detail-controls-row">
          <div className="detail-control-group">
            <span className="detail-meta-label">
              Workflow Status (v{complaint.version || 1})
            </span>
            <div className="status-pills-row">
              {STATUSES.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`btn btn-xs ${
                    complaint.status === status ? "btn-primary" : "btn-secondary"
                  }`}
                  disabled={complaint.status === status}
                  onClick={() => {
                    if (status === "Resolved") {
                      onClose();
                      onOpenResolve(complaint);
                    } else {
                      void handleOptimisticUpdate({ status });
                    }
                  }}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="detail-control-group">
            <span className="detail-meta-label">Priority</span>
            <div className="status-pills-row">
              {PRIORITIES.map((priority) => (
                <button
                  key={priority}
                  type="button"
                  className={`btn btn-xs ${
                    complaint.priority === priority ? "btn-primary" : "btn-secondary"
                  }`}
                  disabled={complaint.priority === priority}
                  onClick={() => void handleOptimisticUpdate({ priority })}
                >
                  {priority}
                </button>
              ))}
            </div>
          </div>

          <div className="detail-control-group">
            <span className="detail-meta-label">
              HOD / Cross-Dept Approval ({complaint.approval?.status || "None"})
            </span>
            <div className="status-pills-row">
              {complaint.approval?.status !== "Pending HOD Approval" && (
                <button
                  type="button"
                  className="btn btn-xs btn-secondary"
                  onClick={() =>
                    onApprovalAction(complaint.complaint_id, {
                      action: "request",
                      note: "Requested higher-level HOD authorization.",
                    })
                  }
                >
                  Request Approval
                </button>
              )}
              {canApprove && complaint.approval?.status === "Pending HOD Approval" && (
                <>
                  <button
                    type="button"
                    className="btn btn-xs btn-resolve"
                    onClick={() =>
                      onApprovalAction(complaint.complaint_id, {
                        action: "approve",
                        note: "Approved by HOD.",
                      })
                    }
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-danger"
                    onClick={() =>
                      onApprovalAction(complaint.complaint_id, {
                        action: "reject",
                        note: "Returned for further review.",
                      })
                    }
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Multi-Criteria CSAT (1-5) + NPS (0-10) + Category-Specific Survey */}
      {complaint.status === "Resolved" && (
        <div className="detail-section survey-panel">
          <h2 className="detail-section-title">Satisfaction Survey (CSAT &amp; NPS)</h2>
          <div className="survey-grid">
            {[
              ["overall", "Overall"],
              ["speed", "Response Speed"],
              ["quality", "Resolution Quality"],
              ["courtesy", "Staff Courtesy"],
            ].map(([key, label]) => (
              <div key={key} className="survey-metric">
                <span className="cell-sub">{label}</span>
                <div className="star-rating-row">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`star-btn ${surveyState[key] >= star ? "is-filled" : ""}`}
                      onClick={() => setSurveyState((prev) => ({ ...prev, [key]: star }))}
                      aria-label={`${label} ${star} stars`}
                    >
                      <IconStar filled={surveyState[key] >= star} size={17} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div style={{ margin: "10px 0" }}>
            <span className="cell-sub">
              Net Promoter Score (NPS): How likely are you to recommend campus support? (0–10)
            </span>
            <div className="nps-scale-row" role="group" aria-label="NPS score 0 to 10">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
                <button
                  key={val}
                  type="button"
                  className={`nps-btn ${surveyState.nps === val ? "is-selected" : ""}`}
                  onClick={() => setSurveyState((prev) => ({ ...prev, nps: val }))}
                  aria-label={`NPS ${val}`}
                >
                  {val}
                </button>
              ))}
            </div>
          </div>
          {categoryQuestions.length > 0 && (
            <div className="bulletin-list" style={{ marginBottom: "8px" }}>
              {categoryQuestions.map((q) => (
                <label key={q.questionId} className="form-field">
                  <span className="cell-sub">{q.prompt}</span>
                  {q.type === "boolean" ? (
                    <select
                      className="inline-select"
                      value={String(categoryAnswers[q.questionId] ?? "true")}
                      onChange={(e) =>
                        setCategoryAnswers((prev) => ({
                          ...prev,
                          [q.questionId]: e.target.value === "true",
                        }))
                      }
                    >
                      <option value="true">Yes</option>
                      <option value="false">No</option>
                    </select>
                  ) : q.type === "rating" ? (
                    <select
                      className="inline-select"
                      value={String(categoryAnswers[q.questionId] ?? "5")}
                      onChange={(e) =>
                        setCategoryAnswers((prev) => ({
                          ...prev,
                          [q.questionId]: Number(e.target.value),
                        }))
                      }
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} / 5
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="form-input form-input-sm"
                      value={String(categoryAnswers[q.questionId] ?? "")}
                      onChange={(e) =>
                        setCategoryAnswers((prev) => ({
                          ...prev,
                          [q.questionId]: e.target.value,
                        }))
                      }
                    />
                  )}
                </label>
              ))}
            </div>
          )}
          <div className="comment-submit-row">
            <input
              type="text"
              className="form-input form-input-sm"
              value={surveyState.comment}
              onChange={(e) => setSurveyState((prev) => ({ ...prev, comment: e.target.value }))}
              placeholder="Optional feedback on the resolution..."
            />
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                onSubmitSurvey(complaint.complaint_id, {
                  ...surveyState,
                  categoryResponses: categoryQuestions.map((q) => ({
                    questionId: q.questionId,
                    prompt: q.prompt,
                    answer:
                      categoryAnswers[q.questionId] ??
                      (q.type === "boolean" ? true : q.type === "rating" ? 5 : ""),
                  })),
                })
              }
            >
              Submit Survey
            </button>
          </div>
        </div>
      )}

      <div className="detail-two-col">
        <LiveTicketThread
          complaint={complaint}
          currentUser={currentUser}
          accessToken={accessToken}
          demoMode={demoMode}
          canManage={canManage}
          onAddComment={onAddComment}
          onReplaceComplaint={onReplaceComplaint}
          onRemoteVersionDrift={(drift) => {
            setConflictState({
              pendingFields: null,
              serverState: drift.ticket,
              message: `${drift.updatedBy || "Another officer"} updated this ticket to v${drift.version}.`,
            });
          }}
          onToast={onToast}
          assignmentExplain={assignmentExplain}
          smartAssigning={smartAssigning}
          onSmartAssign={handleSmartAssign}
          replyTone={replyTone}
          onChangeReplyTone={setReplyTone}
          suggestingReply={suggestingReply}
          onSuggestReply={handleSuggestReply}
          replyCitations={replyCitations}
          externalDraft={externalDraft}
          onConsumeExternalDraft={() => setExternalDraft("")}
        />

        <div className="detail-section">
          <h2 className="detail-section-title">Audit Timeline</h2>
          {(!complaint.history || complaint.history.length === 0) ? (
            <p className="cell-sub">No activity history recorded.</p>
          ) : (
            <ol className="timeline-list">
              {[...complaint.history].reverse().map((entry, idx) => (
                <li key={idx} className="timeline-item">
                  <div className="timeline-dot" aria-hidden="true" />
                  <div className="timeline-content">
                    <div className="timeline-top">
                      <strong>{entry.action}</strong>
                      <span className="cell-sub">
                        {entry.timestamp ? entry.timestamp.slice(0, 10) : ""}
                      </span>
                    </div>
                    {entry.note && <p className="timeline-note">{entry.note}</p>}
                    <span className="cell-sub">By {entry.actor || "System"}</span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

export function DetailDialog({
  open,
  complaint,
  currentUser,
  demoMode,
  accessToken,
  onClose,
  onUpdateFields,
  onOpenResolve,
  onAddComment,
  onSubmitSurvey,
  onReopen,
  onUpvote,
  onApprovalAction,
  onReplaceComplaint,
  onToast,
}) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId} className="dialog-xl">
      {complaint ? (
        <DetailBody
          titleId={titleId}
          complaint={complaint}
          currentUser={currentUser}
          demoMode={demoMode}
          accessToken={accessToken}
          onClose={onClose}
          onUpdateFields={onUpdateFields}
          onOpenResolve={onOpenResolve}
          onAddComment={onAddComment}
          onSubmitSurvey={onSubmitSurvey}
          onReopen={onReopen}
          onUpvote={onUpvote}
          onApprovalAction={onApprovalAction}
          onReplaceComplaint={onReplaceComplaint}
          onToast={onToast}
        />
      ) : null}
    </ModalDialog>
  );
}
