import { useId } from "react";
import { IconAlert, IconClose } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  busy = false,
  onCancel,
  onConfirm,
}) {
  const titleId = useId();

  return (
    <ModalDialog open={open} onClose={onCancel} labelledBy={titleId}>
      <div className="dialog-surface">
        <div className="dialog-header">
          <div className="confirm-title-row">
            <span className="confirm-danger-icon">
              <IconAlert size={20} />
            </span>
            <h1 id={titleId} className="dialog-title">
              {title}
            </h1>
          </div>
          <button
            type="button"
            className="dialog-close-btn"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
          >
            <IconClose size={18} />
          </button>
        </div>

        <p className="confirm-message">{message}</p>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={busy}
            autoFocus
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
