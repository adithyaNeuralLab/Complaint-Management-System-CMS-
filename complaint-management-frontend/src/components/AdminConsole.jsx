import { useState } from "react";
import { ROLES } from "../constants/complaints.js";
import { IconDownload, IconRefresh } from "./Icons.jsx";

export function AdminConsole({
  config,
  users,
  auditLogs,
  complaints,
  currentUser,
  onSaveConfig,
  onToggleUserAvailability,
  onChangeUserRole,
  onRunScheduledReport,
  onArchiveOld,
  onExportBackup,
  onRestoreBackup,
  onSyncErp,
}) {
  const [slaHigh, setSlaHigh] = useState(config?.slaHoursByPriority?.High ?? 24);
  const [slaMed, setSlaMed] = useState(config?.slaHoursByPriority?.Medium ?? 72);
  const [slaLow, setSlaLow] = useState(config?.slaHoursByPriority?.Low ?? 120);
  const [retentionDays, setRetentionDays] = useState(config?.retentionDays ?? 180);
  const [reportFreq, setReportFreq] = useState(config?.scheduledReports?.frequency || "Weekly");
  const [recipients, setRecipients] = useState(
    (config?.scheduledReports?.recipients || ["admin@campus.edu"]).join(", ")
  );
  const [emailEnabled, setEmailEnabled] = useState(config?.notificationChannels?.emailEnabled ?? true);
  const [smsEnabled, setSmsEnabled] = useState(config?.notificationChannels?.smsEnabled ?? true);
  const [whatsappEnabled, setWhatsappEnabled] = useState(config?.notificationChannels?.whatsappEnabled ?? true);
  const [erpUrl, setErpUrl] = useState(config?.erpIntegration?.endpointUrl || "https://erp.campus.edu/api/v1/sync");

  const isAdmin = currentUser?.role === "Administrator";

  const handleSaveAll = (e) => {
    e.preventDefault();
    onSaveConfig({
      slaHoursByPriority: {
        High: Number(slaHigh) || 24,
        Medium: Number(slaMed) || 72,
        Low: Number(slaLow) || 120,
      },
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
    });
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
        </div>

        <div className="admin-actions-row">
          <button type="submit" className="btn btn-sm btn-primary">Save Configuration</button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onRunScheduledReport}>
            Send Scheduled Report Now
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
    </section>
  );
}
