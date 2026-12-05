import { useId, useState } from "react";
import { getSlaStatusInfo } from "../constants/complaints.js";
import { IconClose, IconQr, IconSearch, IconStatus } from "./Icons.jsx";
import { ModalDialog } from "./ModalDialog.jsx";
import { QrCodeBadge } from "./QrCodeBadge.jsx";

function TrackerBody({ titleId, complaints, onLookupApi, onClose, onOpenFullDetail }) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [notFound, setNotFound] = useState(false);

  const handleTrack = async (e) => {
    e.preventDefault();
    const q = query.trim().toUpperCase();
    if (!q) return;
    setNotFound(false);

    const localMatch = complaints.find(
      (c) =>
        c.complaint_id.toUpperCase() === q ||
        String(c.tracking_token || "").toUpperCase() === q
    );
    if (localMatch) {
      setResult(localMatch);
      return;
    }

    const remoteMatch = await onLookupApi(q);
    if (remoteMatch) {
      setResult(remoteMatch);
    } else {
      setResult(null);
      setNotFound(true);
    }
  };

  const sla = result ? getSlaStatusInfo(result) : null;
  const trackUrl =
    result && typeof window !== "undefined"
      ? `${window.location.origin}/?ticket=${encodeURIComponent(result.complaint_id)}`
      : result?.complaint_id || "";

  return (
    <div className="dialog-surface">
      <div className="dialog-header">
        <div className="confirm-title-row">
          <span className="brand-icon"><IconQr size={20} /></span>
          <div>
            <h1 id={titleId} className="dialog-title">Track Complaint &amp; QR Receipt</h1>
            <p className="dialog-subtitle">
              Enter a Ticket ID (e.g. C001) or Private Tracking Token (e.g. TRK-6690F).
            </p>
          </div>
        </div>
        <button type="button" className="dialog-close-btn" onClick={onClose} aria-label="Close">
          <IconClose size={18} />
        </button>
      </div>

      <form className="tracker-search-form" onSubmit={handleTrack}>
        <label htmlFor={inputId} className="visually-hidden">Ticket ID or Tracking Token</label>
        <input
          id={inputId}
          type="text"
          className="form-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Enter C001 or TRK-8841A..."
          autoFocus
        />
        <button type="submit" className="btn btn-primary">
          <IconSearch size={16} />
          <span>Track</span>
        </button>
      </form>

      {notFound && (
        <div className="field-error-box" role="alert">
          No complaint found matching &ldquo;{query}&rdquo;.
        </div>
      )}

      {result && (
        <div className="tracker-result-card">
          <div className="tracker-result-main">
            <div className="detail-header-badges">
              <span className="detail-id-chip">{result.complaint_id}</span>
              {result.tracking_token && (
                <span className="meta-chip">{result.tracking_token}</span>
              )}
              <span className={`badge badge-status-${result.status.toLowerCase().replace(/\s+/g, "-")}`}>
                <IconStatus status={result.status} />
                <span>{result.status}</span>
              </span>
              {sla && (
                <span className={`badge ${sla.overdue ? "badge-priority-high" : "badge-priority-low"}`}>
                  {sla.label}
                </span>
              )}
            </div>

            <p className="tracker-desc">{result.description}</p>
            <div className="tracker-meta-line">
              <span><strong>Category:</strong> {result.category}</span>
              <span><strong>Department:</strong> {result.department || "—"}</span>
              <span><strong>Assigned:</strong> {result.assigned_to || "—"}</span>
            </div>

            <div className="tracker-actions">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  onClose();
                  onOpenFullDetail(result);
                }}
              >
                Open Full Ticket &amp; Timeline
              </button>
            </div>
          </div>

          <div className="tracker-qr-box">
            <QrCodeBadge value={trackUrl} size={116} label={`QR code for ${result.complaint_id}`} />
            <span className="cell-sub">Scan to track</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function TicketTrackerDialog({ open, complaints, onLookupApi, onClose, onOpenFullDetail }) {
  const titleId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId} className="dialog-lg">
      <TrackerBody
        titleId={titleId}
        complaints={complaints}
        onLookupApi={onLookupApi}
        onClose={onClose}
        onOpenFullDetail={onOpenFullDetail}
      />
    </ModalDialog>
  );
}
