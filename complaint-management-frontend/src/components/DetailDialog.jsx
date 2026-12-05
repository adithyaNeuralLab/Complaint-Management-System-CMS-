import { useId, useState } from "react";
import {
  API_BASE_URL,
  ASSIGNEES,
  PRIORITIES,
  STATUSES,
  getSlaStatusInfo,
} from "../constants/complaints.js";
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
}) {
  const authorId = useId();
  const roleId = useId();
  const messageId = useId();

  const [commentAuthor, setCommentAuthor] = useState(currentUser?.name || "");
  const [commentRole, setCommentRole] = useState(currentUser?.role || "Staff");
  const [commentMessage, setCommentMessage] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");

  const [surveyState, setSurveyState] = useState({
    overall: complaint.survey?.overall || complaint.rating || 5,
    speed: complaint.survey?.speed || complaint.rating || 5,
    quality: complaint.survey?.quality || complaint.rating || 5,
    courtesy: complaint.survey?.courtesy || complaint.rating || 5,
    comment: complaint.survey?.comment || "",
  });

  const canManage =
    !currentUser ||
    ["Department Coordinator", "HOD", "Administrator"].includes(currentUser.role);
  const canApprove =
    !currentUser || ["HOD", "Administrator"].includes(currentUser.role);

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
        author: commentAuthor.trim() || "Staff Member",
        role: commentRole,
        message: commentMessage.trim(),
      });
      setCommentMessage("");
    } finally {
      setPostingComment(false);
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

      {complaint.attachments && complaint.attachments.length > 0 && (
        <div className="detail-section">
          <h2 className="detail-section-title">
            <IconPaperclip size={14} /> Attachments ({complaint.attachments.length})
          </h2>
          <div className="attachments-gallery">
            {complaint.attachments.map((att, idx) => {
              const fullUrl =
                att.url?.startsWith("blob:") || att.url?.startsWith("http")
                  ? att.url
                  : demoMode
                  ? att.url
                  : `${API_BASE_URL}${att.url}`;
              const isImage = att.mimeType?.startsWith("image/");
              return (
                <a
                  key={idx}
                  href={fullUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="attachment-card"
                >
                  {isImage && <img src={fullUrl} alt={att.originalName} className="attachment-thumb" />}
                  <span>{att.originalName}</span>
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

          <form className="comment-form" onSubmit={handlePostComment}>
            <div className="comment-form-row">
              <div className="form-field">
                <label htmlFor={authorId} className="visually-hidden">Your name</label>
                <input
                  id={authorId}
                  type="text"
                  className="form-input form-input-sm"
                  value={commentAuthor}
                  onChange={(e) => setCommentAuthor(e.target.value)}
                  placeholder="Your name"
                />
              </div>

              <div className="form-field">
                <label htmlFor={roleId} className="visually-hidden">Role</label>
                <select
                  id={roleId}
                  className="form-input form-input-sm"
                  value={commentRole}
                  onChange={(e) => setCommentRole(e.target.value)}
                >
                  <option value="Student">Student</option>
                  <option value="Faculty">Faculty</option>
                  <option value="Department Coordinator">Coordinator</option>
                  <option value="HOD">HOD</option>
                  <option value="Administrator">Admin</option>
                </select>
              </div>
            </div>

            <div className="comment-submit-row">
              <label htmlFor={messageId} className="visually-hidden">Comment</label>
              <input
                id={messageId}
                type="text"
                className="form-input form-input-sm"
                value={commentMessage}
                onChange={(e) => setCommentMessage(e.target.value)}
                placeholder="Write a follow-up note or reply..."
                required
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={postingComment}>
                {postingComment ? "Posting..." : "Post"}
              </button>
            </div>
          </form>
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
  onClose,
  onUpdateFields,
  onOpenResolve,
  onAddComment,
  onSubmitSurvey,
  onReopen,
  onUpvote,
  onApprovalAction,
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
          onClose={onClose}
          onUpdateFields={onUpdateFields}
          onOpenResolve={onOpenResolve}
          onAddComment={onAddComment}
          onSubmitSurvey={onSubmitSurvey}
          onReopen={onReopen}
          onUpvote={onUpvote}
          onApprovalAction={onApprovalAction}
        />
      ) : null}
    </ModalDialog>
  );
}
