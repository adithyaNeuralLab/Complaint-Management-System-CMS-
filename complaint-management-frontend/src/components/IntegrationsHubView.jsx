import { useCallback, useEffect, useState } from "react";
import { integrationsApi } from "../services/apiClient.js";

const DEMO_BOT_STATUS = {
  channels: [
    {
      channel: "telegram",
      label: "Telegram Bot API",
      webhookUrl: "http://localhost:5000/api/integrations/bots/telegram/webhook",
      authHeader: "X-Telegram-Bot-Api-Secret-Token",
      configured: true,
      connectedUsers: 24,
    },
    {
      channel: "slack",
      label: "Slack Events & Slash Bot",
      webhookUrl: "http://localhost:5000/api/integrations/bots/slack/webhook",
      authHeader: "X-Slack-Signature (HMAC-SHA256)",
      configured: true,
      connectedUsers: 18,
    },
    {
      channel: "teams",
      label: "Microsoft Teams Outgoing Webhook / Bot",
      webhookUrl: "http://localhost:5000/api/integrations/bots/teams/webhook",
      authHeader: "Authorization: HMAC <base64>",
      configured: true,
      connectedUsers: 15,
    },
    {
      channel: "whatsapp",
      label: "WhatsApp Cloud API Bot",
      webhookUrl: "http://localhost:5000/api/integrations/bots/whatsapp/webhook",
      authHeader: "X-Hub-Signature-256 (HMAC-SHA256)",
      configured: true,
      connectedUsers: 42,
    },
  ],
  links: [],
};

const DEMO_CALENDAR = {
  icsFeedUrl: "http://localhost:5000/api/integrations/calendar/ics/demo-ics-token-2026",
  icsFeedToken: "demo-ics-token-2026",
  connections: [
    {
      provider: "google",
      externalCalendarId: "primary",
      syncAppointments: true,
      syncSlaDeadlines: true,
      status: "connected",
      syncedEventCount: 6,
      lastSyncedAt: "2026-12-26T00:10:00.000Z",
    },
  ],
};

const DEMO_ERP = {
  connectors: [
    {
      connectorId: "ERP-MOODLE-01",
      name: "Campus Moodle LMS Connector",
      provider: "moodle",
      baseUrl: "https://lms.campus.example.edu/webservice/rest/server.php",
      scheduleCron: "0 */6 * * *",
      enabled: true,
      lastRunStatus: "completed_with_conflicts",
      lastRunSummary: "Processed 120 users (+4 new, 115 updated, 1 conflict), 240 enrollments",
    },
    {
      connectorId: "ERP-SCIM-01",
      name: "Campus Identity SCIM 2.0 Provisioner",
      provider: "scim",
      baseUrl: "https://idp.campus.example.edu/scim/v2",
      scheduleCron: "0 */2 * * *",
      enabled: true,
      lastRunStatus: "completed",
      lastRunSummary: "SCIM 2.0 endpoint /api/integrations/scim/v2/Users active",
    },
  ],
  recentRuns: [
    {
      runId: "SYNC-DEMO1",
      connectorId: "ERP-MOODLE-01",
      provider: "moodle",
      status: "completed_with_conflicts",
      stats: { processed: 2, created: 1, updated: 0, conflicts: 1, enrollmentsSynced: 1 },
      conflicts: [
        {
          conflictId: "CNF-DEMO1",
          conflictType: "DEPARTMENT_MISMATCH",
          email: "student@campus.edu",
          reason: "Local department 'Computer Science' differs from incoming 'AI & Data Science'",
          resolution: "pending",
        },
      ],
    },
  ],
  enrollments: [
    {
      courseCode: "CS401",
      courseName: "Distributed Systems & Cloud Governance",
      department: "Computer Science",
      semester: "2026-Odd",
      studentEmail: "student@campus.edu",
    },
  ],
};

const DEMO_WEBHOOKS = {
  webhooks: [
    {
      webhookId: "WH-OPS-01",
      name: "Campus Operations SIEM & Incident Bus",
      targetUrl: "https://hooks.campus-ops.example.edu/cms-events",
      events: ["complaint.created", "complaint.resolved", "sos.triggered"],
      secretPreview: "whsec_campus...",
      enabled: true,
      retryPolicy: { maxAttempts: 3, backoffMs: 500 },
      failureCount: 0,
    },
  ],
  logs: [
    {
      deliveryId: "DLV-DEMO01",
      webhookId: "WH-OPS-01",
      event: "webhook.test",
      status: "delivered",
      httpStatus: 200,
      attempts: 1,
      latencyMs: 14,
      signature: "sha256=demo_hmac_signature",
    },
  ],
  eventCatalogue: [
    { event: "complaint.created", description: "New complaint created" },
    { event: "complaint.resolved", description: "Complaint resolved" },
    { event: "sos.triggered", description: "Emergency SOS triggered" },
    { event: "erp.sync.completed", description: "ERP/LMS sync completed" },
  ],
};

const DEMO_DEV_USAGE = {
  summary: {
    totalKeys: 1,
    activeKeys: 1,
    totalRequestsLogged: 14,
    success2xx: 13,
    client4xx: 1,
    rateLimited429: 0,
    avgLatencyMs: 18,
  },
  keys: [
    {
      keyId: "KEY-DEMO1",
      name: "Campus Portal Read-Only Key",
      keyPrefix: "cms_live_demo123",
      scopes: ["complaints:read", "analytics:read"],
      rateLimitPerMin: 60,
      enabled: true,
      totalRequests: 14,
    },
  ],
  recentLogs: [],
  availableScopes: [
    { scope: "complaints:read", description: "Read complaints" },
    { scope: "complaints:write", description: "Create complaints" },
    { scope: "analytics:read", description: "Read KPI stats" },
    { scope: "calendar:read", description: "Read calendar sync" },
  ],
};

const DEMO_SDK = {
  openApiVersion: "4.13.0",
  discoveredEndpointCount: 18,
  snippets: {
    javascript: `export class CampusCmsClient {\n  constructor({ baseUrl = "http://localhost:5000", apiKey }) {\n    this.baseUrl = baseUrl;\n    this.apiKey = apiKey;\n  }\n  listComplaints() {\n    return fetch(\`\${this.baseUrl}/api/v1/complaints\`, { headers: { "X-API-Key": this.apiKey } }).then(r => r.json());\n  }\n}`,
    python: `import requests\nclass CampusCmsClient:\n    def __init__(self, api_key, base_url="http://localhost:5000"):\n        self.base_url = base_url\n        self.headers = {"X-API-Key": api_key}\n    def list_complaints(self):\n        return requests.get(f"{self.base_url}/api/v1/complaints", headers=self.headers).json()`,
  },
};

const DEMO_EMAIL = {
  inboundWebhookUrl: "http://localhost:5000/api/integrations/email/inbound",
  imapConfig: { host: "imap.campus.example.edu", port: 993, mailbox: "INBOX", liveEnabled: false },
  logs: [
    {
      emailId: "EML-DEMO1",
      fromEmail: "student@campus.edu",
      subject: "Re: [CMP-2026-0001] Wi-Fi still unstable in Hostel Block B",
      matchedComplaintId: "CMP-2026-0001",
      action: "threaded_reply",
      source: "webhook",
    },
  ],
};

export function IntegrationsHubView({ currentUser, accessToken, demoMode, onToast, t }) {
  const [subTab, setSubTab] = useState("bots");
  const [botData, setBotData] = useState(DEMO_BOT_STATUS);
  const [botChannel, setBotChannel] = useState("slack");
  const [botInput, setBotInput] = useState("/file Hostel Block B corridor light is flickering");
  const [botReply, setBotReply] = useState(null);

  const [calendarData, setCalendarData] = useState(DEMO_CALENDAR);
  const [erpData, setErpData] = useState(DEMO_ERP);
  const [csvInput, setCsvInput] = useState(
    "externalId,name,email,role,department,courseCode,courseName\nSTU-2026-990,Meera Iyer,meera.iyer@campus.edu,Student,Computer Science,CS402,Operating Systems"
  );

  const [webhookData, setWebhookData] = useState(DEMO_WEBHOOKS);
  const [newHookName, setNewHookName] = useState("");
  const [newHookUrl, setNewHookUrl] = useState("https://hooks.example.edu/cms");
  const [newHookSecret, setNewHookSecret] = useState("");

  const [devUsage, setDevUsage] = useState(DEMO_DEV_USAGE);
  const [sdkData, setSdkData] = useState(DEMO_SDK);
  const [sdkLang, setSdkLang] = useState("javascript");
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState(["complaints:read", "analytics:read"]);
  const [newKeyRateLimit, setNewKeyRateLimit] = useState(60);
  const [createdRawKey, setCreatedRawKey] = useState("");

  const [emailData, setEmailData] = useState(DEMO_EMAIL);
  const [emailFrom, setEmailFrom] = useState("student@campus.edu");
  const [emailSubject, setEmailSubject] = useState("Projector lamp dead in Room LH-204");
  const [emailBody, setEmailBody] = useState("The HDMI projector in Lecture Hall 204 fails to power on.");

  const isAdmin = ["Administrator", "Super Administrator"].includes(currentUser?.role);
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    currentUser?.role
  );

  const refreshData = useCallback(async () => {
    if (demoMode || !accessToken) {
      setBotData(DEMO_BOT_STATUS);
      setCalendarData(DEMO_CALENDAR);
      setErpData(DEMO_ERP);
      setWebhookData(DEMO_WEBHOOKS);
      setDevUsage(DEMO_DEV_USAGE);
      setSdkData(DEMO_SDK);
      setEmailData(DEMO_EMAIL);
      return;
    }

    const tasks = [
      integrationsApi.getBotStatus(accessToken).then(setBotData).catch(() => undefined),
      integrationsApi.getCalendarStatus(accessToken).then(setCalendarData).catch(() => undefined),
      integrationsApi.getDeveloperUsage(accessToken).then(setDevUsage).catch(() => undefined),
      integrationsApi.getSdkSnippets().then(setSdkData).catch(() => undefined),
    ];

    if (isStaff) {
      tasks.push(
        integrationsApi.getErpConnectors(accessToken).then(setErpData).catch(() => undefined),
        integrationsApi.listWebhooks(accessToken).then(setWebhookData).catch(() => undefined),
        integrationsApi.getEmailLogs(accessToken).then(setEmailData).catch(() => undefined)
      );
    }
    await Promise.all(tasks);
  }, [accessToken, demoMode, isStaff]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await refreshData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [refreshData]);

  const handleSimulateBot = async (e) => {
    e.preventDefault();
    if (!botInput.trim()) return;
    if (demoMode || !accessToken) {
      setBotReply({
        channel: botChannel,
        intent: botInput.startsWith("/file") ? "file_complaint" : "chatbot_qa",
        replyText: `[Demo ${botChannel.toUpperCase()} Bot] Processed "${botInput}" via shared RAG/LLM chatbot service.`,
      });
      onToast?.("Simulated chat bot interaction (Demo).");
      return;
    }
    try {
      const res = await integrationsApi.simulateBotMessage(accessToken, {
        channel: botChannel,
        text: botInput,
      });
      setBotReply(res);
      onToast?.(`Bot replied via ${botChannel.toUpperCase()} (${res.intent}).`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleConnectCalendar = async (provider) => {
    if (demoMode || !accessToken) {
      setCalendarData((prev) => ({
        ...prev,
        connections: [
          ...prev.connections.filter((c) => c.provider !== provider),
          { provider, externalCalendarId: "primary", status: "connected", syncedEventCount: 5 },
        ],
      }));
      onToast?.(`Connected ${provider} calendar (Demo).`);
      return;
    }
    try {
      await integrationsApi.connectCalendar(accessToken, { provider, authCode: `oauth-demo-${provider}` });
      onToast?.(`Connected ${provider} OAuth calendar.`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleSyncCalendar = async () => {
    if (demoMode || !accessToken) {
      onToast?.("Synced 6 appointments & SLA deadlines (Demo).");
      return;
    }
    try {
      const res = await integrationsApi.syncCalendar(accessToken);
      const count = (res.synced || []).reduce((acc, s) => acc + (s.syncedEventCount || 0), 0);
      onToast?.(`Synced ${count} calendar event(s) to connected OAuth calendars.`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleRotateIcs = async () => {
    if (demoMode || !accessToken) {
      onToast?.("Rotated personal ICS feed URL (Demo).");
      return;
    }
    try {
      const res = await integrationsApi.rotateIcsToken(accessToken);
      setCalendarData((prev) => ({ ...prev, icsFeedUrl: res.icsFeedUrl, icsFeedToken: res.icsFeedToken }));
      onToast?.("Rotated personal .ics subscription token.");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleRunErpSync = async (connectorId, withCsv = false) => {
    if (demoMode || !accessToken) {
      onToast?.(`Triggered ${connectorId} sync (Demo).`);
      return;
    }
    try {
      const res = await integrationsApi.runErpSync(
        accessToken,
        connectorId,
        withCsv ? { csvContent: csvInput } : {}
      );
      onToast?.(`ERP sync ${res.run.runId}: ${res.run.stats.created} created, ${res.run.stats.conflicts} conflicts.`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleResolveConflict = async (runId, conflictId, resolution) => {
    if (demoMode || !accessToken) {
      setErpData((prev) => ({
        ...prev,
        recentRuns: prev.recentRuns.map((r) =>
          r.runId === runId
            ? {
                ...r,
                conflicts: r.conflicts.map((c) =>
                  c.conflictId === conflictId ? { ...c, resolution } : c
                ),
              }
            : r
        ),
      }));
      onToast?.(`Conflict ${conflictId} marked ${resolution} (Demo).`);
      return;
    }
    try {
      await integrationsApi.resolveErpConflict(accessToken, runId, conflictId, resolution);
      onToast?.(`Resolved conflict ${conflictId} (${resolution}).`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleCreateWebhook = async (e) => {
    e.preventDefault();
    if (!newHookName.trim() || !newHookUrl.trim()) return;
    if (demoMode || !accessToken) {
      setNewHookSecret("whsec_demo_hmac_generated_key");
      onToast?.(`Created outbound webhook "${newHookName}" (Demo).`);
      return;
    }
    try {
      const res = await integrationsApi.createWebhook(accessToken, {
        name: newHookName.trim(),
        targetUrl: newHookUrl.trim(),
        events: ["complaint.created", "complaint.resolved", "sos.triggered"],
      });
      setNewHookSecret(res.signingSecret);
      setNewHookName("");
      onToast?.(`Webhook ${res.webhook.webhookId} created. Save the HMAC signing secret now.`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleTestFireWebhook = async (webhookId) => {
    if (demoMode || !accessToken) {
      onToast?.(`Test-fired HMAC webhook ${webhookId} -> HTTP 200 (Demo).`);
      return;
    }
    try {
      const res = await integrationsApi.testFireWebhook(accessToken, webhookId);
      onToast?.(
        `Test-fired ${webhookId}: ${res.delivery.status} (HTTP ${res.delivery.httpStatus}, ${res.delivery.latencyMs}ms).`
      );
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleCreateApiKey = async (e) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    if (demoMode || !accessToken) {
      setCreatedRawKey("cms_live_demo_generated_key_9876543210abcdef");
      onToast?.(`Minted scoped API key "${newKeyName}" (Demo).`);
      return;
    }
    try {
      const res = await integrationsApi.createApiKey(accessToken, {
        name: newKeyName.trim(),
        scopes: newKeyScopes,
        rateLimitPerMin: Number(newKeyRateLimit) || 60,
      });
      setCreatedRawKey(res.rawKey);
      setNewKeyName("");
      onToast?.(`API key ${res.apiKey.keyPrefix}... created. Copy it now!`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleRevokeApiKey = async (keyId) => {
    if (demoMode || !accessToken) {
      onToast?.(`Revoked API key ${keyId} (Demo).`);
      return;
    }
    try {
      await integrationsApi.revokeApiKey(accessToken, keyId);
      onToast?.(`Revoked API key ${keyId}.`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleSimulateEmail = async (e) => {
    e.preventDefault();
    if (!emailFrom.trim() || !emailSubject.trim()) return;
    if (demoMode || !accessToken) {
      onToast?.(`Processed inbound email "${emailSubject}" (Demo).`);
      return;
    }
    try {
      const res = await integrationsApi.simulateInboundEmail(accessToken, {
        from: emailFrom.trim(),
        subject: emailSubject.trim(),
        text: emailBody.trim(),
      });
      onToast?.(res.message || `Email processed (${res.action}).`);
      await refreshData();
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const toggleScope = (scope) => {
    setNewKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const label = (key, fallback) => (t ? t(`integrations.${key}`, fallback) : fallback);

  return (
    <section className="hub-container" aria-label="Integrations & Developer Hub">
      <div className="view-tabs view-tabs-wrap" role="tablist" aria-label="Integrations sections">
        {[
          ["bots", label("botsTab", "Chat Bots")],
          ["calendar", label("calendarTab", "Calendar Sync")],
          ["erp", label("erpTab", "ERP / LMS & SCIM")],
          ["webhooks", label("webhooksTab", "Outbound Webhooks")],
          ["developer", label("developerTab", "Developer API & SDK")],
          ["email", label("emailTab", "Email-to-Ticket")],
        ].map(([key, title]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={subTab === key}
            className="view-tab-btn"
            onClick={() => setSubTab(key)}
          >
            {title}
          </button>
        ))}
      </div>

      {/* 1. CHAT-CHANNEL BOTS */}
      {subTab === "bots" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>Multi-Channel Bot Endpoints (Telegram · Slack · Teams · WhatsApp)</h3>
            <p className="cell-sub">
              Reuses the RAG/LLM chatbot service for Q&amp;A and supports <code>/file</code> and{" "}
              <code>/status CMP-...</code> with cryptographic webhook verification.
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Webhook URL</th>
                    <th>Auth Verification</th>
                    <th>Linked Users</th>
                  </tr>
                </thead>
                <tbody>
                  {(botData.channels || []).map((ch) => (
                    <tr key={ch.channel}>
                      <td><strong>{ch.label}</strong></td>
                      <td><code>{ch.webhookUrl}</code></td>
                      <td>{ch.authHeader}</td>
                      <td>{ch.connectedUsers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form className="panel-card" onSubmit={handleSimulateBot}>
            <h3>Test Chat-Channel Bot Simulator</h3>
            <label className="form-field">
              <span>Channel</span>
              <select value={botChannel} onChange={(e) => setBotChannel(e.target.value)}>
                <option value="telegram">Telegram</option>
                <option value="slack">Slack</option>
                <option value="teams">Microsoft Teams</option>
                <option value="whatsapp">WhatsApp Cloud API</option>
              </select>
            </label>
            <label className="form-field">
              <span>Message (try <code>/file ...</code>, <code>/status CMP-2026-0001</code>, or a policy question)</span>
              <input
                type="text"
                value={botInput}
                onChange={(e) => setBotInput(e.target.value)}
                placeholder="/file Water cooler broken in Library 2nd floor"
              />
            </label>
            <button type="submit" className="btn btn-primary btn-sm">
              Send Bot Message
            </button>
            {botReply && (
              <div className="status-banner status-banner-demo" style={{ marginTop: "0.75rem" }}>
                <div>
                  <strong>{botReply.channel.toUpperCase()} ({botReply.intent}):</strong>
                  <pre style={{ whiteSpace: "pre-wrap", margin: "0.35rem 0 0" }}>{botReply.replyText}</pre>
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* 2. CALENDAR SYNC & PERSONAL ICS FEED */}
      {subTab === "calendar" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>Personal RFC 5545 (.ics) Calendar Feed</h3>
            <p className="cell-sub">
              Subscribe in Apple Calendar, Google Calendar, or Outlook for live appointments and SLA deadline alerts.
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <code data-testid="ics-feed-url">{calendarData.icsFeedUrl}</code>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleRotateIcs}>
                Rotate Secret URL
              </button>
            </div>
          </div>

          <div className="panel-card">
            <h3>Google Calendar &amp; Microsoft Outlook OAuth 2.0 Sync</h3>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => handleConnectCalendar("google")}
              >
                Connect Google Calendar
              </button>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => handleConnectCalendar("outlook")}
              >
                Connect Outlook Calendar
              </button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleSyncCalendar}>
                Sync Appointments &amp; SLA Now
              </button>
            </div>
            {(calendarData.connections || []).length === 0 ? (
              <p className="cell-sub">No OAuth calendars connected yet.</p>
            ) : (
              <ul>
                {(calendarData.connections || []).map((c) => (
                  <li key={c.provider}>
                    <strong>{c.provider.toUpperCase()}</strong> ({c.externalCalendarId}) —{" "}
                    {c.status} · {c.syncedEventCount || 0} synced event(s)
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* 3. ERP / LMS & SCIM 2.0 CONNECTORS */}
      {subTab === "erp" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>ERP / LMS / SCIM 2.0 Connectors</h3>
            <p className="cell-sub">
              Syncs students, faculty, departments &amp; course enrollments with scheduled runs and conflict detection.
              SCIM 2.0 endpoint: <code>/api/integrations/scim/v2/Users</code>.
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Connector</th>
                    <th>Provider</th>
                    <th>Schedule</th>
                    <th>Last Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(erpData.connectors || []).map((c) => (
                    <tr key={c.connectorId}>
                      <td><strong>{c.name}</strong> ({c.connectorId})</td>
                      <td>{c.provider.toUpperCase()}</td>
                      <td><code>{c.scheduleCron}</code></td>
                      <td>{c.lastRunStatus}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={!isAdmin && !demoMode}
                          onClick={() => handleRunErpSync(c.connectorId, false)}
                        >
                          Run Sync
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ marginTop: "0.75rem" }}>
              <label className="form-field">
                <span>CSV Directory &amp; Course Enrollment Batch Sync</span>
                <textarea rows={3} value={csvInput} onChange={(e) => setCsvInput(e.target.value)} />
              </label>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={!isAdmin && !demoMode}
                onClick={() => handleRunErpSync("ERP-MOODLE-01", true)}
              >
                Import CSV via Moodle Connector
              </button>
            </div>
          </div>

          <div className="panel-card">
            <h3>Sync Conflict Report &amp; Course Enrollments</h3>
            {(erpData.recentRuns || []).flatMap((run) =>
              (run.conflicts || []).map((c) => (
                <div key={c.conflictId} className="status-banner" style={{ marginBottom: "0.5rem" }}>
                  <div>
                    <strong>{c.conflictType}</strong> ({c.email}) — {c.reason} [Status: {c.resolution}]
                  </div>
                  {c.resolution === "pending" && (
                    <div style={{ display: "flex", gap: "0.35rem" }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={() => handleResolveConflict(run.runId, c.conflictId, "keep_local")}
                      >
                        Keep Local
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => handleResolveConflict(run.runId, c.conflictId, "accept_incoming")}
                      >
                        Accept Incoming
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
            <p className="cell-sub">
              Synced Course Enrollments: <strong>{(erpData.enrollments || []).length}</strong>
            </p>
          </div>
        </div>
      )}

      {/* 4. OUTBOUND WEBHOOKS */}
      {subTab === "webhooks" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleCreateWebhook}>
            <h3>Create HMAC-SHA256 Outbound Webhook</h3>
            <label className="form-field">
              <span>Webhook Name</span>
              <input
                type="text"
                value={newHookName}
                onChange={(e) => setNewHookName(e.target.value)}
                placeholder="SIEM / PagerDuty Incident Hook"
              />
            </label>
            <label className="form-field">
              <span>Public HTTPS Target URL (SSRF-validated)</span>
              <input
                type="url"
                value={newHookUrl}
                onChange={(e) => setNewHookUrl(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-sm btn-primary" disabled={!isAdmin && !demoMode}>
              Register Webhook
            </button>
            {newHookSecret && (
              <p className="cell-sub" style={{ marginTop: "0.5rem" }}>
                One-Time Signing Secret: <code>{newHookSecret}</code>
              </p>
            )}
          </form>

          <div className="panel-card">
            <h3>Subscriptions, Test Fire &amp; Delivery Logs</h3>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Webhook</th>
                    <th>Events</th>
                    <th>Retry Policy</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(webhookData.webhooks || []).map((w) => (
                    <tr key={w.webhookId}>
                      <td><strong>{w.name}</strong><br /><code>{w.targetUrl}</code></td>
                      <td>{(w.events || []).join(", ")}</td>
                      <td>{w.retryPolicy?.maxAttempts || 3}x / {w.retryPolicy?.backoffMs || 500}ms</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleTestFireWebhook(w.webhookId)}
                        >
                          Test Fire
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h4 style={{ marginTop: "0.75rem" }}>Recent Deliveries ({(webhookData.logs || []).length})</h4>
            <ul>
              {(webhookData.logs || []).slice(0, 6).map((l) => (
                <li key={l.deliveryId}>
                  <code>{l.event}</code> → <strong>{l.status}</strong> (HTTP {l.httpStatus}, {l.attempts} attempt, {l.latencyMs}ms)
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 5. PUBLIC DEVELOPER API & AUTO-GENERATED SDK SNIPPETS */}
      {subTab === "developer" && (
        <div className="hub-grid">
          <div className="panel-card">
            <h3>Developer API Keys &amp; Usage Dashboard</h3>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              <span>Active Keys: <strong>{devUsage.summary?.activeKeys ?? 0}</strong></span>
              <span>Requests Logged: <strong>{devUsage.summary?.totalRequestsLogged ?? 0}</strong></span>
              <span>2xx OK: <strong>{devUsage.summary?.success2xx ?? 0}</strong></span>
              <span>429 Rate-Limited: <strong>{devUsage.summary?.rateLimited429 ?? 0}</strong></span>
              <span>Avg Latency: <strong>{devUsage.summary?.avgLatencyMs ?? 0}ms</strong></span>
            </div>

            <form onSubmit={handleCreateApiKey} style={{ marginBottom: "0.75rem" }}>
              <label className="form-field">
                <span>Key Label</span>
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Student Mobile Widget API Key"
                />
              </label>
              <label className="form-field">
                <span>Rate Limit (req / min)</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={newKeyRateLimit}
                  onChange={(e) => setNewKeyRateLimit(Number(e.target.value))}
                />
              </label>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
                {(devUsage.availableScopes || DEMO_DEV_USAGE.availableScopes).map((s) => (
                  <label key={s.scope} style={{ display: "inline-flex", gap: "0.25rem", alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={newKeyScopes.includes(s.scope)}
                      onChange={() => toggleScope(s.scope)}
                    />
                    <code>{s.scope}</code>
                  </label>
                ))}
              </div>
              <button type="submit" className="btn btn-sm btn-primary">
                Generate Scoped API Key
              </button>
            </form>

            {createdRawKey && (
              <div className="status-banner status-banner-demo" style={{ marginBottom: "0.75rem" }}>
                <span>Save API Key now: <code data-testid="created-api-key">{createdRawKey}</code></span>
              </div>
            )}

            <ul>
              {(devUsage.keys || []).map((k) => (
                <li key={k.keyId} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.25rem" }}>
                  <strong>{k.name}</strong> (<code>{k.keyPrefix}...</code>) · {(k.scopes || []).join(", ")} · {k.rateLimitPerMin}/min
                  {k.enabled && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => handleRevokeApiKey(k.keyId)}
                    >
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="panel-card">
            <h3>Auto-Generated SDK Snippets (OpenAPI v{sdkData.openApiVersion || "4.13.0"})</h3>
            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <button
                type="button"
                className={`btn btn-sm ${sdkLang === "javascript" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setSdkLang("javascript")}
              >
                JavaScript (fetch)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${sdkLang === "python" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setSdkLang("python")}
              >
                Python (requests)
              </button>
            </div>
            <pre
              data-testid="sdk-snippet-code"
              style={{ overflowX: "auto", padding: "0.75rem", background: "var(--surface-muted, #0f172a)", borderRadius: "8px", fontSize: "0.82rem" }}
            >
              {sdkLang === "python" ? sdkData.snippets?.python : sdkData.snippets?.javascript}
            </pre>
          </div>
        </div>
      )}

      {/* 6. EMAIL-TO-TICKET */}
      {subTab === "email" && (
        <div className="hub-grid">
          <form className="panel-card" onSubmit={handleSimulateEmail}>
            <h3>Email-to-Ticket Inbound Parser (Webhook &amp; IMAP)</h3>
            <p className="cell-sub">
              Inbound Webhook: <code>{emailData.inboundWebhookUrl}</code> · IMAP:{" "}
              <code>{emailData.imapConfig?.host}:{emailData.imapConfig?.port}</code> ({emailData.imapConfig?.mailbox})
            </p>
            <label className="form-field">
              <span>From Email</span>
              <input type="email" value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Subject (include <code>[CMP-2026-0001]</code> to thread a reply)</span>
              <input type="text" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Body</span>
              <textarea rows={3} value={emailBody} onChange={(e) => setEmailBody(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-sm btn-primary">
              Process Inbound Email
            </button>
          </form>

          <div className="panel-card">
            <h3>Inbound Email Threading Log</h3>
            <ul>
              {(emailData.logs || []).map((log) => (
                <li key={log.emailId}>
                  <strong>{log.action}</strong> → <code>{log.matchedComplaintId || "none"}</code> ·{" "}
                  {log.fromEmail}: {log.subject}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
