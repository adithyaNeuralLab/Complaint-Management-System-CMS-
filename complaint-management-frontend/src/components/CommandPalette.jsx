import { useMemo, useState } from "react";

export function CommandPalette({ open, onClose, commands = [] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        (cmd.group || "").toLowerCase().includes(q) ||
        (cmd.keywords || "").toLowerCase().includes(q)
    );
  }, [commands, query]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: "560px", width: "92%" }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Command Palette (Ctrl+K)</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Esc
          </button>
        </div>
        <div style={{ padding: "0.75rem 1rem" }}>
          <input
            type="text"
            autoFocus
            aria-label="Search commands and workspace views"
            placeholder="Jump to a module, file a complaint, open SOS, or toggle language…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: "100%", marginBottom: "0.75rem" }}
          />
          <ul
            role="listbox"
            aria-label="Matching commands"
            style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: "320px", overflowY: "auto" }}
          >
            {filtered.length === 0 ? (
              <li className="cell-sub" style={{ padding: "0.5rem" }}>
                No matching commands for &ldquo;{query}&rdquo;.
              </li>
            ) : (
              filtered.map((cmd) => (
                <li key={cmd.id} style={{ marginBottom: "0.35rem" }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      width: "100%",
                      justifyContent: "space-between",
                      display: "flex",
                    }}
                    onClick={() => {
                      const handler = cmd.action || cmd.run;
                      if (typeof handler === "function") handler();
                      setQuery("");
                      onClose();
                    }}
                  >
                    <span>
                      <strong>{cmd.label}</strong>{" "}
                      <span className="cell-sub">({cmd.group})</span>
                    </span>
                    {cmd.shortcut && <code>{cmd.shortcut}</code>}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
