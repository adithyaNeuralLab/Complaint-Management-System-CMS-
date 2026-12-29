const FALLBACK_WHATS_NEW = {
  version: "5.0.0",
  releaseDate: "2026-12-29",
  headline: "Campus CMS v5.0.0 — Cloud-Native Launch, SRE Observability & 9-Language UX",
  highlights: [
    {
      category: "UX & Accessibility",
      title: "Command Palette (Ctrl+K), Shortcuts (?) & Guided Role Tours",
      summary: "Jump anywhere instantly, switch across 9 languages including RTL Urdu (ur), and onboard new roles in seconds.",
    },
    {
      category: "Cloud & SRE",
      title: "Kubernetes, Helm, Terraform, OpenTelemetry & Grafana Alerts",
      summary: "Production manifests, Canary/Blue-Green deployments, scheduled cloud backups, and W3C distributed tracing.",
    },
    {
      category: "Supply Chain & Flags",
      title: "CodeQL, Trivy, CycloneDX SBOM, Cosign & DB Feature Flags",
      summary: "Signed Docker images, automated vulnerability gates, and progressive percentage-based feature rollouts.",
    },
  ],
};

export function WhatsNewModal({
  open,
  onClose,
  whatsNew = FALLBACK_WHATS_NEW,
  featureFlags = [],
  isAdmin = false,
  onToggleFlag,
}) {
  if (!open) return null;
  const data = whatsNew || FALLBACK_WHATS_NEW;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="What's New in Campus CMS v5.0.0"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "640px", width: "94%" }}>
        <div className="modal-header">
          <div>
            <h3 style={{ margin: 0 }}>What&apos;s New · v{data.version}</h3>
            <span className="cell-sub">{data.headline}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div style={{ padding: "1rem", maxHeight: "70vh", overflowY: "auto" }}>
          {(data.highlights || []).map((item) => (
            <div key={item.title} className="panel-card" style={{ marginBottom: "0.75rem" }}>
              <span className="cell-sub"><strong>{item.category}</strong></span>
              <h4 style={{ margin: "0.25rem 0" }}>{item.title}</h4>
              <p className="cell-sub" style={{ margin: 0 }}>{item.summary}</p>
            </div>
          ))}

          {featureFlags.length > 0 && (
            <div style={{ marginTop: "1rem" }}>
              <h4 style={{ marginBottom: "0.5rem" }}>Live Feature Flags ({featureFlags.length})</h4>
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {featureFlags.map((flag) => (
                  <li
                    key={flag.key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "0.4rem 0",
                      borderBottom: "1px solid var(--border-subtle, #334155)",
                    }}
                  >
                    <div>
                      <strong>{flag.name}</strong> (<code>{flag.key}</code> · {flag.rolloutPercent}%)
                      <div className="cell-sub">{flag.description}</div>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${flag.enabled ? "btn-primary" : "btn-secondary"}`}
                      disabled={!isAdmin}
                      onClick={() => onToggleFlag?.(flag.key, !flag.enabled)}
                    >
                      {flag.enabled ? "Enabled" : "Disabled"}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
