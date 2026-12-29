import { useState } from "react";

const ROLE_TOURS = {
  Student: [
    {
      title: "File & Track Grievances Effortlessly",
      body: "Use Submit Complaint (shortcut N), scan a facility QR code, or message our Telegram/Slack/WhatsApp bots. Track progress live or privately via Anonymous Mode.",
    },
    {
      title: "Campus Services, Hostel & Offline PWA",
      body: "Request hostel room maintenance, rate mess meals, report shuttle delays, check Lost & Found AI matches, and queue offline drafts with Dexie IndexedDB.",
    },
    {
      title: "Safety First: SOS & Live GPS",
      body: "Use the SOS Alert button or Shake-to-SOS with explicit live GPS consent to alert Campus Security Control Room immediately.",
    },
  ],
  "Department Coordinator": [
    {
      title: "Smart Triage & Incident Clustering",
      body: "Open Smart Triage to inspect auto-clustered duplicate incidents, At-Risk SLA queues, and transparent 'Why Assigned' scoring.",
    },
    {
      title: "Real-Time Collaboration & AI Suggest Reply",
      body: "Use Live Thread internal staff notes, @mentions, slash canned responses (/closing), and editable AI Suggest Reply drafts.",
    },
    {
      title: "Preventive Maintenance & Spare Parts",
      body: "Track IoT anomaly auto-tickets, complete PM checklists with photo + digital signature proof, and log spare-part costs per ticket.",
    },
  ],
  Administrator: [
    {
      title: "Enterprise Analytics, Security & Privacy",
      body: "Review MTTR/MTTA heatmaps, seasonal staffing forecasts, WebAuthn Passkeys, Fine-Grained RBAC Matrix, hash-chain audit integrity, and DPDP/GDPR erasure requests.",
    },
    {
      title: "Integrations, Multi-Tenant & Feature Flags",
      body: "Configure Moodle/SCIM ERP syncs, HMAC outbound webhooks, scoped Developer API keys, multi-tenant branding, and progressive feature-flag rollouts.",
    },
    {
      title: "Observability & Cloud Resilience",
      body: "Monitor Prometheus /metrics, OpenTelemetry W3C traces, Grafana SRE alerts, Redis cache hit rates, and scheduled cloud backups.",
    },
  ],
};

export function OnboardingTourModal({ open, role = "Student", onClose }) {
  const [stepIndex, setStepIndex] = useState(0);
  if (!open) return null;

  const tourKey = ROLE_TOURS[role]
    ? role
    : ["HOD", "Super Administrator"].includes(role)
    ? "Administrator"
    : ["Warden", "Statutory Committee", "Faculty"].includes(role)
    ? "Department Coordinator"
    : "Student";
  const steps = ROLE_TOURS[tourKey];
  const current = steps[Math.min(stepIndex, steps.length - 1)];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Guided onboarding tour"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "520px", width: "92%" }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>
            Guided Tour · {role} ({stepIndex + 1}/{steps.length})
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Skip
          </button>
        </div>
        <div style={{ padding: "1rem" }}>
          <h4 style={{ marginTop: 0 }}>{current.title}</h4>
          <p className="cell-sub" style={{ lineHeight: 1.55 }}>{current.body}</p>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: "1rem" }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
            >
              Previous
            </button>
            {stepIndex < steps.length - 1 ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setStepIndex((i) => i + 1)}
              >
                Next Step
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setStepIndex(0);
                  onClose();
                }}
              >
                Finish Tour
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
