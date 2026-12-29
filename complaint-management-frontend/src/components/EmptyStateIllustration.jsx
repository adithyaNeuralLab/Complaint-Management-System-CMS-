export function EmptyStateIllustration({
  variant = "complaints",
  title = "Nothing here yet",
  subtitle = "Create a new record or adjust your active filters.",
  actionLabel,
  onAction,
}) {
  return (
    <div
      className="panel-card"
      data-testid={`empty-state-${variant}`}
      style={{ textAlign: "center", padding: "2rem 1.25rem" }}
    >
      <svg
        width="88"
        height="88"
        viewBox="0 0 88 88"
        fill="none"
        aria-hidden="true"
        style={{ marginBottom: "0.75rem" }}
      >
        <circle cx="44" cy="44" r="40" fill="rgba(59,130,246,0.12)" />
        <rect x="24" y="22" width="40" height="44" rx="8" stroke="#3b82f6" strokeWidth="2.5" />
        <line x1="33" y1="36" x2="55" y2="36" stroke="#60a5fa" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="33" y1="45" x2="50" y2="45" stroke="#60a5fa" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="56" cy="56" r="10" fill="#1d4ed8" />
        <path d="M52 56l2.8 2.8L60.5 53" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <h4 style={{ margin: "0 0 0.35rem" }}>{title}</h4>
      <p className="cell-sub" style={{ margin: "0 0 0.9rem" }}>{subtitle}</p>
      {actionLabel && onAction && (
        <button type="button" className="btn btn-primary btn-sm" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
