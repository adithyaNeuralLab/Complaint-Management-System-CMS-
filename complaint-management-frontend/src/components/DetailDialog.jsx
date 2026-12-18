import { useId, useState } from "react";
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
import { governanceApi, triageApi } from "../services/apiClient.js";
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
  const messageId = useId();

  const [commentMessage, setCommentMessage] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [suggestingReply, setSuggestingReply] = useState(false);
  const [replyTone, setReplyTone] = useState("empathetic");
  const [replyCitations, setReplyCitations] = useState([]);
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
    comment: complaint.survey?.comment || "",
  });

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

  const handlePostComment = async (event) => {
    event.preventDefault();
    if (!commentMessage.trim()) return;
    setPostingComment(true);
    try {
      await onAddComment(complaint.complaint_id, {
        author: currentUser?.name || "Demo User",
        role: currentUser?.role || "Student",
        message: commentMessage.trim(),
      });
      setCommentMessage("");
      setReplyCitations([]);
    } finally {
      setPostingComment(false);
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
        setCommentMessage(buildLocalDraft());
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

      setCommentMessage(data.suggestedReply || buildLocalDraft());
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
                  {isImage && <img src={fullUrl} alt={att.originalName} className="attachment-thumb" />}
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

      {/* Approval & Workflow Controls */}
      {canManage && (
        <div className="detail-controls-row">
          <div className="detail-control-group">
            <span className="detail-meta-label">Workflow Status</span>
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
                      onUpdateFields(complaint.complaint_id, { status });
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
                  onClick={() =>
                    onUpdateFields(complaint.complaint_id, { priority })
                  }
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

      {/* Multi-Criteria Satisfaction Survey */}
      {complaint.status === "Resolved" && (
        <div className="detail-section survey-panel">
          <h2 className="detail-section-title">Satisfaction Survey</h2>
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
              onClick={() => onSubmitSurvey(complaint.complaint_id, surveyState)}
            >
              Submit Survey
            </button>
          </div>
        </div>
      )}

      <div className="detail-two-col">
        <div className="detail-section">
          <h2 className="detail-section-title">
            Comments ({complaint.comments?.length || 0})
          </h2>

          <div className="comments-list">
            {(!complaint.comments || complaint.comments.length === 0) ? (
              <p className="cell-sub">No follow-up comments yet.</p>
            ) : (
              complaint.comments.map((c, idx) => (
                <div key={c._id || idx} className="comment-item">
                  <div className="comment-header">
                    <strong>{c.author}</strong>
                    <span className="comment-role-tag">{c.role}</span>
                    <span className="cell-sub">
                      {c.created_at ? c.created_at.slice(0, 10) : ""}
                    </span>
                  </div>
                  <p className="comment-text">{c.message}</p>
                </div>
              ))
            )}
          </div>

          {currentUser || demoMode ? (
            <form className="comment-form" onSubmit={handlePostComment}>
              {canManage && (
                <div className="why-assigned-box">
                  <div className="suggest-reply-bar">
                    <strong>Why Assigned (Skill &amp; Workload Score)</strong>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={handleSmartAssign}
                      disabled={smartAssigning}
                    >
                      {smartAssigning ? "Scoring..." : "Smart Auto-Assign"}
                    </button>
                  </div>
                  {assignmentExplain ? (
                    <>
                      <p className="cell-sub" style={{ margin: "4px 0" }}>
                        {assignmentExplain.summary}
                      </p>
                      <div className="chat-citations">
                        {(assignmentExplain.factors || []).map((f) => (
                          <span key={f.factor} className="meta-chip" title={f.detail}>
                            {f.factor}: {f.points}/{f.weight}
                          </span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="cell-sub" style={{ margin: "4px 0 0" }}>
                      Click &ldquo;Smart Auto-Assign&rdquo; to evaluate officer skills, shift hours, leave status &amp; capacity.
                    </p>
                  )}
                </div>
              )}
              <div className="suggest-reply-bar">
                <span className="cell-sub">
                  Posting as <strong>{currentUser?.name || "Demo User"}</strong> ({currentUser?.role || "Student"})
                </span>
                {canManage && (
                  <div className="suggest-reply-controls">
                    <select
                      aria-label="Suggested reply tone"
                      className="inline-select"
                      value={replyTone}
                      onChange={(e) => setReplyTone(e.target.value)}
                    >
                      <option value="empathetic">Empathetic</option>
                      <option value="formal">Formal</option>
                      <option value="concise">Concise</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary"
                      onClick={handleSuggestReply}
                      disabled={suggestingReply}
                    >
                      {suggestingReply ? "Drafting..." : "Suggest Reply"}
                    </button>
                  </div>
                )}
              </div>
              {replyCitations.length > 0 && (
                <div className="chat-citations" aria-label="Policy citations for draft">
                  <span className="cell-sub">Policy references:</span>
                  {replyCitations.map((c) => (
                    <span key={c.sourceId} className="meta-chip">
                      [{c.sourceId}] {c.title}
                    </span>
                  ))}
                </div>
              )}
              <div className="comment-submit-row">
                <label htmlFor={messageId} className="visually-hidden">Comment</label>
                <textarea
                  id={messageId}
                  rows={2}
                  className="form-input form-input-sm"
                  value={commentMessage}
                  onChange={(e) => setCommentMessage(e.target.value)}
                  placeholder="Write a follow-up note or click 'Suggest Reply' to draft..."
                  required
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={postingComment}>
                  {postingComment ? "Posting..." : "Post"}
                </button>
              </div>
            </form>
          ) : (
            <p className="cell-sub">Sign in to post follow-up comments.</p>
          )}
        </div>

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
