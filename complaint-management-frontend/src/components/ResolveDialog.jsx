import { useId, useState } from "react";
import { IconClose } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

function ResolveBody({ titleId, complaint, submitting, onCancel, onConfirm }) {
  const feedbackId = useId();
  const [feedback, setFeedback] = useState(
    complaint?.feedback || "Issue investigated and resolved."
  );

  const handleSubmit = (event) => {
    event.preventDefault();
    onConfirm(complaint.complaint_id, feedback.trim() || "Issue resolved successfully.");
  };

  return (
    <div className="dialog-surface">
      <div className="dialog-header">
        <div>
          <h1 id={titleId} className="dialog-title">
            Resolve {complaint?.complaint_id}
          </h1>
          <p className="dialog-subtitle">
            Record resolution notes for {complaint?.student_name} ({complaint?.category}).
          </p>
        </div>
        <button
          type="button"
          className="dialog-close-btn"
          onClick={onCancel}
          aria-label="Close dialog"
        >
          <IconClose size={18} />
        </button>
      </div>

      <form className="dialog-form" onSubmit={handleSubmit}>
        <div className="form-field">
          <label htmlFor={feedbackId} className="form-label">
            Resolution Feedback / Action Taken
          </label>
          <textarea
            id={feedbackId}
            rows={3}
            className="form-textarea"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Describe how the issue was resolved..."
            required
            autoFocus
          />
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-resolve" disabled={submitting}>
            {submitting ? "Resolving..." : "Confirm Resolution"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function ResolveDialog({
  open,
  complaint,
  submitting,
  onClose,
  onConfirm,
}) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId}>
      {complaint ? (
        <ResolveBody
          titleId={titleId}
          complaint={complaint}
          submitting={submitting}
          onCancel={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </ModalDialog>
  );
}
