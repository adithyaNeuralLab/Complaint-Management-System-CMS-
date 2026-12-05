import { IconAlert, IconCheckCircle, IconClose } from "./Icons.jsx";

export function ToastContainer({ toasts, onDismiss }) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-region" aria-live="polite" aria-label="Notifications">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`toast toast-${toast.type || "info"}`}
        >
          <span className="toast-icon">
            {toast.type === "error" ? (
              <IconAlert size={16} />
            ) : (
              <IconCheckCircle size={16} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="toast-close"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <IconClose size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
