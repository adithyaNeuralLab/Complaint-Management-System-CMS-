import { useId, useState } from "react";
import { ASSIGNEES, PRIORITIES, STATUSES } from "../constants/complaints.js";
import {
  IconClose,
  IconPriority,
  IconStar,
  IconStatus,
} from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function DetailBody({
  titleId,
  complaint,
  onClose,
  onUpdateFields,
  onOpenResolve,
  onAddComment,
  onRate,
}) {
  const authorId = useId();
  const roleId = useId();
  const messageId = useId();

  const [commentAuthor, setCommentAuthor] = useState("");
  const [commentRole, setCommentRole] = useState("Staff");
  const [commentMessage, setCommentMessage] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const priorityClass = `badge-priority-${complaint.priority.toLowerCase()}`;
  const statusSlug = complaint.status.toLowerCase().replace(/\s+/g, "-");
  const statusClass = `badge-status-${statusSlug}`;

  const handlePostComment = async (event) => {
    event.preventDefault();
    if (!commentMessage.trim()) return;
    setPostingComment(true);
    try {
      await onAddComment(complaint.complaint_id, {
        author: commentAuthor.trim() || (commentRole === "Student" ? complaint.student_name : "Staff Member"),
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
          <span className={`badge ${statusClass}`}>
            <IconStatus status={complaint.status} />
            <span>{complaint.status}</span>
          </span>
          <span className={`badge ${priorityClass}`}>
            <IconPriority priority={complaint.priority} />
            <span>{complaint.priority} Priority</span>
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

      <h1 id={titleId} className="detail-heading">
        {complaint.category} Complaint by {complaint.student_name}
      </h1>

      <div className="detail-meta-grid">
        <div className="detail-meta-item">
          <span className="detail-meta-label">Student ID</span>
          <span>{complaint.student_id || "—"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Email</span>
          <span>{complaint.student_email || "—"}</span>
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
          <span className="detail-meta-label">Resolution Date</span>
          <span>{complaint.resolution_date || "Pending"}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Assigned To</span>
          <select
            aria-label="Assigned handler"
            className="inline-select"
            value={complaint.assigned_to || ""}
            onChange={(e) =>
              onUpdateFields(complaint.complaint_id, {
                assigned_to: e.target.value,
              })
            }
          >
            {ASSIGNEES.map((person) => (
              <option key={person} value={person}>
                {person}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="detail-section">
        <h2 className="detail-section-title">Description</h2>
        <p className="detail-description-box">{complaint.description}</p>
      </div>

      {complaint.feedback && (
        <div className="detail-section">
          <h2 className="detail-section-title">Resolution / Staff Notes</h2>
          <p className="detail-feedback-box">{complaint.feedback}</p>
        </div>
      )}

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
      </div>

      {complaint.status === "Resolved" && (
        <div className="detail-section rating-section">
          <h2 className="detail-section-title">Student Satisfaction Rating</h2>
          <div className="star-rating-row" role="group" aria-label="Rate resolution from 1 to 5 stars">
            {[1, 2, 3, 4, 5].map((star) => {
              const active = (complaint.rating || 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  className={`star-btn ${active ? "is-filled" : ""}`}
                  aria-label={`Rate ${star} out of 5 stars`}
                  aria-pressed={complaint.rating === star}
                  onClick={() => onRate(complaint.complaint_id, star)}
                >
                  <IconStar filled={active} size={20} />
                </button>
              );
            })}
            <span className="cell-sub">
              {complaint.rating ? `${complaint.rating} / 5` : "Click to rate"}
            </span>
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
                <label htmlFor={authorId} className="visually-hidden">
                  Your name
                </label>
                <input
                  id={authorId}
                  type="text"
                  className="form-input form-input-sm"
                  value={commentAuthor}
                  onChange={(e) => setCommentAuthor(e.target.value)}
                  placeholder="Your name (optional)"
                />
              </div>

              <div className="form-field">
                <label htmlFor={roleId} className="visually-hidden">
                  Role
                </label>
                <select
                  id={roleId}
                  className="form-input form-input-sm"
                  value={commentRole}
                  onChange={(e) => setCommentRole(e.target.value)}
                >
                  <option value="Staff">Staff</option>
                  <option value="Admin">Admin</option>
                  <option value="Student">Student</option>
                </select>
              </div>
            </div>

            <div className="comment-submit-row">
              <label htmlFor={messageId} className="visually-hidden">
                Add a follow-up comment
              </label>
              <input
                id={messageId}
                type="text"
                className="form-input form-input-sm"
                value={commentMessage}
                onChange={(e) => setCommentMessage(e.target.value)}
                placeholder="Write a follow-up note or reply..."
                required
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={postingComment}
              >
                {postingComment ? "Posting..." : "Post"}
              </button>
            </div>
          </form>
        </div>

        <div className="detail-section">
          <h2 className="detail-section-title">Activity Timeline</h2>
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
  onClose,
  onUpdateFields,
  onOpenResolve,
  onAddComment,
  onRate,
}) {
  const titleId = useId();
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="dialog-xl"
    >
      {complaint ? (
        <DetailBody
          titleId={titleId}
          complaint={complaint}
          onClose={onClose}
          onUpdateFields={onUpdateFields}
          onOpenResolve={onOpenResolve}
          onAddComment={onAddComment}
          onRate={onRate}
        />
      ) : null}
    </ModalDialog>
  );
}
