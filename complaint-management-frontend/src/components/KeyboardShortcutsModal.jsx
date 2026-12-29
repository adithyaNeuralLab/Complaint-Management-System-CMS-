const SHORTCUTS = [
  { keys: "Ctrl + K / ⌘ + K", action: "Open Command Palette (jump to any view or action)" },
  { keys: "?", action: "Toggle Keyboard Shortcuts Cheat-Sheet" },
  { keys: "N", action: "Open New Complaint dialog (when not typing in a field)" },
  { keys: "T", action: "Open Ticket Tracker / QR lookup" },
  { keys: "W", action: "Open What's New (v5.0.0) & Feature Flags modal" },
  { keys: "G", action: "Start Role-Based Guided Onboarding Tour" },
  { keys: "Esc", action: "Close active modal, palette, or dialog" },
];

export function KeyboardShortcutsModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts cheat sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "520px", width: "92%" }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Keyboard Shortcuts (?)</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div style={{ padding: "0.75rem 1rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Shortcut</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {SHORTCUTS.map((item) => (
                <tr key={item.keys}>
                  <td><code>{item.keys}</code></td>
                  <td>{item.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
