import { useState } from "react";
import { ModalDialog } from "./ModalDialog.jsx";

const SOS_TYPES = [
  "Medical Emergency",
  "Safety / Electrical Hazard",
  "Harassment / Ragging Alert",
  "Security Incident / Trespassing",
  "Fire / Gas Emergency",
];

export function EmergencySosDialog({ open, onClose, currentUser, onTriggerSos }) {
  const [sosType, setSosType] = useState(SOS_TYPES[0]);
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState(currentUser?.phone || "");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onTriggerSos({
        sos_type: sosType,
        location: location.trim() || "Campus Grounds",
        student_name: currentUser?.name || "Campus SOS Reporter",
        student_phone: phone.trim(),
        description:
          description.trim() ||
          `URGENT SOS: ${sosType} reported at ${location.trim() || "Campus Grounds"}. Immediate response needed.`,
      });
      setLocation("");
      setDescription("");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog open={open} onClose={onClose} title="Emergency Campus SOS Dispatch" width="md">
      <div className="sos-alert-box" role="alert">
        <strong>Immediate Escalation:</strong> Dispatches live alerts to Campus Security, Chief Warden, Medical Desk, and Administrators (1h SLA).
      </div>
      <form className="modal-form" onSubmit={handleSubmit}>
        <label className="field-label">
          Emergency Category
          <select value={sosType} onChange={(e) => setSosType(e.target.value)} className="field-control">
            {SOS_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Exact Campus Location / Building
          <input
            type="text"
            required
            placeholder="e.g., Hostel Block B Gate / Lab 204"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="field-control"
          />
        </label>
        <label className="field-label">
          Callback Phone (Optional)
          <input
            type="tel"
            placeholder="+91-98..."
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="field-control"
          />
        </label>
        <label className="field-label">
          Situation Details
          <textarea
            rows={3}
            placeholder="Briefly describe who/what needs immediate assistance..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field-control"
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-danger" disabled={busy}>
            {busy ? "Dispatching..." : "Send Immediate SOS Alert"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
