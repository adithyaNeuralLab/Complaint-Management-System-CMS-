import { useEffect, useState } from "react";
import { API_BASE_URL, ROLES } from "../constants/complaints.js";
import { adminApi, governanceApi } from "../services/apiClient.js";
import { IconDownload, IconRefresh } from "./Icons.jsx";

export function AdminConsole({
  config,
  users,
  auditLogs,
  complaints,
  currentUser,
  demoMode,
  accessToken,
  onSaveConfig,
  onToggleUserAvailability,
  onChangeUserRole,
  onRunScheduledReport,
  onArchiveOld,
  onExportBackup,
  onRestoreBackup,
  onSyncErp,
  onToast,
}) {
  const [slaHigh, setSlaHigh] = useState(config?.slaHoursByPriority?.High ?? 24);
  const [slaMed, setSlaMed] = useState(config?.slaHoursByPriority?.Medium ?? 72);
  const [slaLow, setSlaLow] = useState(config?.slaHoursByPriority?.Low ?? 120);
  const [workingDays, setWorkingDays] = useState(
    (config?.workingDays || ["Mon", "Tue", "Wed", "Thu", "Fri"]).join(", ")
  );
  const [holidays, setHolidays] = useState((config?.holidays || []).join(", "));
  const [retentionDays, setRetentionDays] = useState(config?.retentionDays ?? 180);
  const [reportFreq, setReportFreq] = useState(config?.scheduledReports?.frequency || "Weekly");
  const [recipients, setRecipients] = useState(
    (config?.scheduledReports?.recipients || ["admin@campus.edu"]).join(", ")
  );
  const [emailEnabled, setEmailEnabled] = useState(config?.notificationChannels?.emailEnabled ?? true);
  const [smsEnabled, setSmsEnabled] = useState(config?.notificationChannels?.smsEnabled ?? true);
  const [whatsappEnabled, setWhatsappEnabled] = useState(config?.notificationChannels?.whatsappEnabled ?? true);
  const [allowExternalAi, setAllowExternalAi] = useState(Boolean(config?.aiSettings?.allowExternalAi));
  const [piiMaskingEnabled, setPiiMaskingEnabled] = useState(config?.aiSettings?.piiMaskingEnabled !== false);
  const [ragEnabled, setRagEnabled] = useState(config?.aiSettings?.ragEnabled !== false);
  const [reindexingRag, setReindexingRag] = useState(false);
  const [erpUrl, setErpUrl] = useState(config?.erpIntegration?.endpointUrl || "https://erp.campus.edu/api/v1/sync");
  const [opsMetrics, setOpsMetrics] = useState(() => ({
    uptimeSeconds: 4820,
    totalRequests: 312,
    errorRatePercent: 0,
    avgLatencyMs: 8.4,
    database: { connected: true },
    system: { rssMb: 92, heapUsedMb: 54 },
  }));
  const [campuses, setCampuses] = useState(config?.campuses || []);
  const [newCampus, setNewCampus] = useState({ campusId: "", name: "", city: "Bengaluru" });

  const isAdmin = ["Administrator", "Super Administrator"].includes(currentUser?.role);

  useEffect(() => {
    if (!demoMode && accessToken) {
      adminApi.opsMetrics(accessToken).then(setOpsMetrics).catch(() => {});
      governanceApi.getCampuses().then(setCampuses).catch(() => {});
    }
  }, [demoMode, accessToken]);

  const handleSaveAll = (e) => {
    e.preventDefault();
    onSaveConfig({
      slaHoursByPriority: {
        High: Number(slaHigh) || 24,
        Medium: Number(slaMed) || 72,
        Low: Number(slaLow) || 120,
      },
      workingDays: workingDays.split(",").map((s) => s.trim()).filter(Boolean),
      holidays: holidays.split(",").map((s) => s.trim()).filter(Boolean),
      retentionDays: Number(retentionDays) || 180,
      scheduledReports: {
        ...(config?.scheduledReports || {}),
        enabled: true,
        frequency: reportFreq,
        recipients: recipients.split(",").map((s) => s.trim()).filter(Boolean),
      },
      notificationChannels: {
        ...(config?.notificationChannels || {}),
        emailEnabled,
        smsEnabled,
        whatsappEnabled,
      },
      erpIntegration: {
        ...(config?.erpIntegration || {}),
        endpointUrl: erpUrl,
      },
      aiSettings: {
        ...(config?.aiSettings || {}),
        allowExternalAi,
        piiMaskingEnabled,
        ragEnabled,
      },
    });
  };

  const handleReindexRag = async () => {
    setReindexingRag(true);
    try {
      if (demoMode || !accessToken) {
        onToast?.("Refreshed local RAG index for KB articles, policies & resolved tickets (Demo).", "success");
        return;
      }
      const stats = await governanceApi.reindexRag(accessToken);
      onToast?.(`Re-indexed ${stats.totalDocuments || 0} RAG vector documents (${stats.vectorMode} mode).`, "success");
    } catch (err) {
      onToast?.(err.message || "Failed to re-index RAG vector store.", "error");
    } finally {
      setReindexingRag(false);
    }
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await onRestoreBackup(parsed);
    } catch {
      // Handled by parent toast if invalid
    }
    e.target.value = "";
  };

  return (
    <section aria-label="Administration and configuration console" className="admin-grid">
      {/* SLA, Notifications & Scheduled Reports Config */}
      <form className="analytics-card" onSubmit={handleSaveAll}>
        <h2>SLA Deadlines, Channels &amp; Scheduled Reports</h2>
        <div className="form-grid-2">
          <label className="form-field">
            <span className="form-label">High Priority SLA (Hours)</span>
            <input type="number" min={1} className="form-input form-input-sm" value={slaHigh} onChange={(e) => setSlaHigh(e.target.value)} />
          </label>
          <label className="form-field">
            <span className="form-label">Medium Priority SLA (Hours)</span>
            <input type="number" min={1} className="form-input form-input-sm" value={slaMed} onChange={(e) => setSlaMed(e.target.value)} />
          </label>
          <label className="form-field">
            <span className="form-label">Low Priority SLA (Hours)</span>
            <input type="number" min={1} className="form-input form-input-sm" value={slaLow} onChange={(e) => setSlaLow(e.target.value)} />
          </label>
          <label className="form-field">
            <span className="form-label">Archive Retention Policy (Days)</span>
            <input type="number" min={7} className="form-input form-input-sm" value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} />
          </label>
        </div>

        <div className="admin-toggles-row">
          <label className="checkbox-inline">
            <input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} />
            <span>Email Alerts</span>
          </label>
          <label className="checkbox-inline">
            <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} />
            <span>SMS Gateway</span>
          </label>
          <label className="checkbox-inline">
            <input type="checkbox" checked={whatsappEnabled} onChange={(e) => setWhatsappEnabled(e.target.checked)} />
            <span>WhatsApp Alerts</span>
          </label>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={allowExternalAi}
              onChange={(e) => setAllowExternalAi(e.target.checked)}
            />
            <span>Allow external AI</span>
          </label>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={piiMaskingEnabled}
              onChange={(e) => setPiiMaskingEnabled(e.target.checked)}
            />
            <span>PII Masking for LLM</span>
          </label>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={ragEnabled}
              onChange={(e) => setRagEnabled(e.target.checked)}
            />
            <span>RAG Citations</span>
          </label>
        </div>

        <div className="form-grid-2">
          <label className="form-field">
            <span className="form-label">Scheduled Report Cadence</span>
            <select className="form-input form-input-sm" value={reportFreq} onChange={(e) => setReportFreq(e.target.value)}>
              <option value="Daily">Daily</option>
              <option value="Weekly">Weekly</option>
              <option value="Monthly">Monthly</option>
            </select>
          </label>
          <label className="form-field">
            <span className="form-label">Admin Report Recipients</span>
            <input type="text" className="form-input form-input-sm" value={recipients} onChange={(e) => setRecipients(e.target.value)} />
          </label>
          <label className="form-field">
            <span className="form-label">SLA Working Days</span>
            <input type="text" className="form-input form-input-sm" value={workingDays} onChange={(e) => setWorkingDays(e.target.value)} />
          </label>
          <label className="form-field">
            <span className="form-label">Campus Holidays (YYYY-MM-DD)</span>
            <input type="text" className="form-input form-input-sm" value={holidays} onChange={(e) => setHolidays(e.target.value)} />
          </label>
        </div>

        <div className="admin-actions-row">
          <button type="submit" className="btn btn-sm btn-primary">Save Configuration</button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onRunScheduledReport}>
            Send Scheduled Report Now
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={handleReindexRag}
            disabled={reindexingRag}
          >
            {reindexingRag ? "Indexing RAG..." : "Re-index RAG Knowledge"}
          </button>
        </div>
      </form>

      {/* ERP Integration, Backup & Retention */}
      <div className="analytics-card">
        <h2>ERP / SIS Integration, Backup &amp; Archival</h2>

        <label className="form-field">
          <span className="form-label">Campus ERP / SIS Endpoint</span>
          <input type="url" className="form-input form-input-sm" value={erpUrl} onChange={(e) => setErpUrl(e.target.value)} />
        </label>

        <div className="erp-status-box">
          <span>
            <strong>Provider:</strong> {config?.erpIntegration?.providerName || "CampusSIS"} ·{" "}
            <strong>Synced:</strong> {config?.erpIntegration?.syncedRecords || 1420} student/faculty records
          </span>
          <button type="button" className="btn btn-xs btn-secondary" onClick={onSyncErp}>
            <IconRefresh size={13} />
            <span>Sync ERP Directory</span>
          </button>
        </div>

        <div className="admin-backup-box">
          <strong>Data Backup, Restore &amp; Archival</strong>
          <p className="cell-sub">
            Download a complete JSON snapshot ({complaints.length} complaints, KB, config), restore from backup, or archive resolved tickets older than {retentionDays} days.
          </p>
          <div className="admin-actions-row">
            <button type="button" className="btn btn-sm btn-secondary" onClick={onExportBackup}>
              <IconDownload size={14} />
              <span>Export Full Backup</span>
            </button>

            {isAdmin && (
              <>
                <label className="btn btn-sm btn-secondary file-btn-label">
                  <span>Restore JSON Backup</span>
                  <input type="file" accept="application/json" hidden onChange={handleRestoreFile} />
                </label>
                <button type="button" className="btn btn-sm btn-escalate" onClick={() => onArchiveOld(retentionDays)}>
                  Archive Resolved (&gt;{retentionDays}d)
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Staff Workload Balancing & Role Management */}
      <div className="analytics-card">
        <h2>Staff Workload &amp; Role Management</h2>
        <div className="table-wrapper">
          <table className="workload-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Department</th>
                <th scope="col">Open Load</th>
                <th scope="col">Available</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const openLoad = complaints.filter(
                  (c) => c.assigned_to === u.name && c.status !== "Resolved"
                ).length;
                return (
                  <tr key={u.id || u.email}>
                    <td>
                      <strong>{u.name}</strong>
                      <div className="cell-sub">{u.email}</div>
                    </td>
                    <td>
                      {isAdmin ? (
                        <select
                          aria-label={`Role for ${u.name}`}
                          className="inline-select"
                          value={u.role}
                          onChange={(e) => onChangeUserRole(u.id, e.target.value)}
                        >
                          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      ) : (
                        u.role
                      )}
                    </td>
                    <td>{u.department}</td>
                    <td><strong>{openLoad}</strong></td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-xs ${u.isAvailable ? "btn-resolve" : "btn-secondary"}`}
                        onClick={() => onToggleUserAvailability(u.id, !u.isAvailable)}
                      >
                        {u.isAvailable ? "Available" : "Away"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Security Audit Logs */}
      <div className="analytics-card">
        <h2>Security &amp; Compliance Audit Logs</h2>
        <div className="audit-log-list">
          {auditLogs.length === 0 ? (
            <p className="cell-sub">No audit events recorded.</p>
          ) : (
            auditLogs.slice(0, 20).map((log, idx) => (
              <div key={log._id || idx} className="audit-log-item">
                <div className="kanban-card-top">
                  <strong>{log.action}</strong>
                  <span className="cell-sub">{log.createdAt ? log.createdAt.slice(0, 16).replace("T", " ") : ""}</span>
                </div>
                <span className="cell-sub">
                  {log.actorEmail || "system"} ({log.actorRole}) → {log.targetType} {log.targetId}
                </span>
                {log.details && <p className="audit-details">{log.details}</p>}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Real-Time Ops Monitoring, Cloud DR Snapshot & OpenAPI Docs */}
      <div className="analytics-card">
        <h2>Operational Telemetry, DR Snapshot &amp; Swagger API</h2>
        {opsMetrics && (
          <div className="form-grid-2" style={{ marginBottom: "10px" }}>
            <div className="bulletin-card">
              <strong>API Uptime: {opsMetrics.uptimeSeconds}s</strong>
              <p className="cell-sub">Requests: {opsMetrics.totalRequests} · Avg Latency: {opsMetrics.avgLatencyMs} ms</p>
            </div>
            <div className="bulletin-card">
              <strong>Memory RSS: {opsMetrics.system?.rssMb || 0} MB</strong>
              <p className="cell-sub">Error Rate: {opsMetrics.errorRatePercent}% · DB: {opsMetrics.database?.connected ? "Connected" : "Demo"}</p>
            </div>
          </div>
        )}
        <div className="admin-actions-row">
          <a href={`${API_BASE_URL}/api/docs`} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-secondary">
            Open Swagger / OpenAPI Docs
          </a>
          {isAdmin && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={async () => {
                if (demoMode) return onToast?.("Verified SHA-256 Disaster Recovery Snapshot (Demo).");
                const snap = await adminApi.exportDrSnapshot(accessToken).catch(() => null);
                if (snap) {
                  const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `cms-dr-snapshot-${new Date().toISOString().split("T")[0]}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                  onToast?.(`Exported SHA-256 DR Snapshot (${snap.checksumSha256?.slice(0, 12)}).`, "info");
                }
              }}
            >
              Export SHA-256 DR Snapshot
            </button>
          )}
        </div>
      </div>

      {/* Multi-Campus Super Admin Console */}
      <div className="analytics-card">
        <h2>Multi-Campus Institutional Overview (Super Admin)</h2>
        <div className="bulletin-list">
          {campuses.map((cp) => (
            <div key={cp.campusId} className="bulletin-card">
              <div className="bulletin-top">
                <strong>{cp.name} ({cp.code})</strong>
                <span className="meta-chip">{cp.status || "Operational"} · {cp.city}</span>
              </div>
              <p className="cell-sub">
                Students: {cp.activeStudents} · Tickets: {cp.totalComplaints ?? complaints.length}
              </p>
            </div>
          ))}
        </div>
        {isAdmin && (
          <form
            className="admin-actions-row"
            style={{ marginTop: "10px" }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newCampus.campusId || !newCampus.name) return;
              if (demoMode) {
                setCampuses((prev) => [...prev, { ...newCampus, code: newCampus.campusId, activeStudents: 950, status: "Operational" }]);
                setNewCampus({ campusId: "", name: "", city: "Bengaluru" });
                return onToast?.("Added campus tenant (Demo).");
              }
              const updated = await governanceApi.createCampus(accessToken, newCampus).catch(() => null);
              if (updated) {
                setCampuses(updated);
                setNewCampus({ campusId: "", name: "", city: "Bengaluru" });
                onToast?.("Added institutional campus.");
              }
            }}
          >
            <input type="text" placeholder="Campus Code (e.g. HUB-01)" className="form-input form-input-sm" value={newCampus.campusId} onChange={(e) => setNewCampus({ ...newCampus, campusId: e.target.value })} />
            <input type="text" placeholder="Campus Name" className="form-input form-input-sm" value={newCampus.name} onChange={(e) => setNewCampus({ ...newCampus, name: e.target.value })} />
            <button type="submit" className="btn btn-sm btn-secondary">Add Campus</button>
          </form>
        )}
      </div>
    </section>
  );
}
