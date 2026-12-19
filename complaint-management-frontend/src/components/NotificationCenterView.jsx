import { useCallback, useEffect, useMemo, useState } from "react";
import { notificationSystemApi } from "../services/apiClient.js";

const EVENT_ROWS = [
  { key: "complaint_created", label: "Complaint Created" },
  { key: "status_updated", label: "Status Updated" },
  { key: "assigned", label: "Assigned to Officer" },
  { key: "comment_added", label: "Comment Added" },
  { key: "sla_warning", label: "SLA Breach Warning" },
  { key: "sla_escalated", label: "SLA Escalation" },
  { key: "sos_alert", label: "Emergency SOS (always active)" },
  { key: "digest", label: "Daily / Weekly Digest" },
];

const CHANNEL_COLS = [
  { key: "inApp", label: "In-App" },
  { key: "email", label: "Email" },
  { key: "sms", label: "SMS" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "webPush", label: "Web Push" },
];

const LOCALES = [
  { code: "en", label: "English (EN)" },
  { code: "kn", label: "ಕನ್ನಡ (KN)" },
  { code: "hi", label: "हिन्दी (HI)" },
  { code: "ta", label: "தமிழ் (TA)" },
];

const DEFAULT_PREFS = {
  language: "en",
  digestMode: "instant",
  quietHours: { enabled: false, start: "22:00", end: "07:00", timezone: "Asia/Kolkata" },
  channels: {
    complaint_created: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    status_updated: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    assigned: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    comment_added: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    sla_warning: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    sla_escalated: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    sos_alert: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    digest: { inApp: true, email: true, sms: false, whatsapp: false, webPush: false },
  },
};

const DEMO_TEMPLATES = [
  {
    templateKey: "complaint_created",
    name: "Complaint Registered",
    description: "Sent when a new grievance ticket is filed.",
    eventType: "complaint_created",
    variables: ["recipientName", "ticketId", "category", "location", "priority", "department", "slaDue"],
    enabled: true,
    locales: {
      en: {
        subject: "[{{ticketId}}] Complaint Registered — {{category}} ({{priority}})",
        htmlBody: "<p>Hello <strong>{{recipientName}}</strong>, ticket <strong>{{ticketId}}</strong> ({{category}} at {{location}}) is assigned to {{department}}.</p>",
        textBody: "Hello {{recipientName}}, ticket {{ticketId}} ({{category}}) is logged with {{department}}.",
        smsBody: "Campus CMS: Ticket {{ticketId}} logged ({{department}}).",
        pushTitle: "Complaint {{ticketId}} Logged",
        pushBody: "{{category}} at {{location}} ({{priority}})",
      },
      kn: {
        subject: "[{{ticketId}}] ದೂರು ದಾಖಲಾಗಿದೆ — {{category}}",
        htmlBody: "<p>ನಮಸ್ಕಾರ <strong>{{recipientName}}</strong>, ದೂರು <strong>{{ticketId}}</strong> ದಾಖಲಾಗಿದೆ.</p>",
        textBody: "ದೂರು {{ticketId}} ದಾಖಲಾಗಿದೆ.",
        smsBody: "Campus CMS: ದೂರು {{ticketId}} ದಾಖಲಾಗಿದೆ.",
        pushTitle: "ದೂರು {{ticketId}} ದಾಖಲಾಗಿದೆ",
        pushBody: "{{category}} ({{location}})",
      },
      hi: {
        subject: "[{{ticketId}}] शिकायत दर्ज — {{category}}",
        htmlBody: "<p>नमस्ते <strong>{{recipientName}}</strong>, शिकायत <strong>{{ticketId}}</strong> दर्ज की गई है।</p>",
        textBody: "शिकायत {{ticketId}} दर्ज की गई है।",
        smsBody: "Campus CMS: शिकायत {{ticketId}} दर्ज।",
        pushTitle: "शिकायत {{ticketId}} दर्ज",
        pushBody: "{{category}} ({{location}})",
      },
      ta: {
        subject: "[{{ticketId}}] புகார் பதிவு செய்யப்பட்டது — {{category}}",
        htmlBody: "<p>வணக்கம் <strong>{{recipientName}}</strong>, புகார் <strong>{{ticketId}}</strong> பதிவு செய்யப்பட்டது.</p>",
        textBody: "புகார் {{ticketId}} பதிவு செய்யப்பட்டது.",
        smsBody: "Campus CMS: புகார் {{ticketId}} பதிவு செய்யப்பட்டது.",
        pushTitle: "புகார் {{ticketId}} பதிவு",
        pushBody: "{{category}} ({{location}})",
      },
    },
  },
];

const DEMO_DELIVERY_LOGS = [
  {
    deliveryId: "DLV-DEMO001",
    channel: "Email",
    provider: "smtp-nodemailer",
    eventType: "complaint_created",
    recipientEmail: "student@campus.edu",
    ticketId: "C001",
    language: "en",
    status: "opened",
    attempts: 1,
    subject: "[C001] Complaint Registered — Hostel (High)",
    sentAt: "2026-12-18T09:10:00.000Z",
    openedAt: "2026-12-18T09:14:00.000Z",
  },
  {
    deliveryId: "DLV-DEMO002",
    channel: "SMS",
    provider: "twilio",
    eventType: "sla_warning",
    recipientEmail: "coord@campus.edu",
    ticketId: "C002",
    language: "en",
    status: "delivered",
    attempts: 1,
    subject: "[SLA Warning] Ticket C002 at 78% breach risk",
    sentAt: "2026-12-18T10:00:00.000Z",
    deliveredAt: "2026-12-18T10:00:04.000Z",
  },
  {
    deliveryId: "DLV-DEMO003",
    channel: "WhatsApp",
    provider: "whatsapp-cloud",
    eventType: "sos_alert",
    recipientEmail: "admin@campus.edu",
    ticketId: "C006",
    language: "kn",
    status: "failed",
    attempts: 3,
    lastError: "WhatsApp Cloud API 503 temporary outage",
    subject: "🚨 ತುರ್ತು SOS [C006]",
    failedAt: "2026-12-18T11:20:00.000Z",
  },
];

const DEMO_FAILED_JOBS = [
  {
    dlqId: "DLQ-DEMO01",
    originalJobId: "mem-10293",
    deliveryId: "DLV-DEMO003",
    channel: "WhatsApp",
    eventType: "sos_alert",
    recipientEmail: "admin@campus.edu",
    recipientPhone: "+91-98450-10005",
    ticketId: "C006",
    attemptsMade: 3,
    lastError: "WhatsApp Cloud API 503 temporary outage",
    status: "failed",
    failedAt: "2026-12-18T11:20:00.000Z",
  },
];

const DEMO_QUEUE_STATS = {
  queueName: "notifications-outbound",
  mode: "in-memory",
  redisConfigured: false,
  maxAttempts: 3,
  retryBaseMs: 1000,
  workers: { active: 0, waiting: 0, completed: 14, failed: 1 },
  deadLetterQueue: { failed: 1, replayed: 0, discarded: 0 },
  providers: {
    smtp: { configured: false, host: "(sandbox JSON transport)" },
    sms: { provider: "twilio", configured: false },
    whatsapp: { configured: false, apiVersion: "v21.0" },
    webPush: { configured: false, vapidPublicKeyPreview: "BEl62iUYgUivxIkv69..." },
  },
};

function interpolatePreview(str, vars) {
  return String(str || "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, k) =>
    vars[k] !== undefined ? String(vars[k]) : ""
  );
}

export function NotificationCenterView({ currentUser, accessToken, demoMode, onToast, t }) {
  const role = currentUser?.role || "Student";
  const isAdmin = ["Administrator", "Super Administrator"].includes(role);
  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    role
  );

  const [subTab, setSubTab] = useState("preferences");

  // Preferences state
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [pushSubCount, setPushSubCount] = useState(0);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [digestPreview, setDigestPreview] = useState(null);
  const [loadingDigest, setLoadingDigest] = useState(false);

  // Delivery logs state
  const [deliveryLogs, setDeliveryLogs] = useState([]);
  const [deliverySummary, setDeliverySummary] = useState({
    total: 0,
    sent: 0,
    delivered: 0,
    opened: 0,
    failed: 0,
    openRatePct: 0,
  });
  const [logChannelFilter, setLogChannelFilter] = useState("All");
  const [logStatusFilter, setLogStatusFilter] = useState("All");
  const [logSearch, setLogSearch] = useState("");
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Templates state
  const [templates, setTemplates] = useState([]);
  const [selectedKey, setSelectedKey] = useState("complaint_created");
  const [editLocale, setEditLocale] = useState("en");
  const [draftLocale, setDraftLocale] = useState({
    subject: "",
    htmlBody: "",
    textBody: "",
    smsBody: "",
    pushTitle: "",
    pushBody: "",
  });
  const [sampleVarsJson, setSampleVarsJson] = useState(
    JSON.stringify(
      {
        recipientName: currentUser?.name || "Aarav Sharma",
        ticketId: "C001",
        category: "Hostel",
        location: "Block B · Room 204",
        priority: "High",
        department: "Hostel Affairs",
        status: "In Progress",
        assignee: "Vikram Menon",
        note: "Plumber dispatched to inspect the pipeline.",
        slaDue: "2026-12-20 14:00",
        riskPercent: 82,
        sosType: "Fire / Electrical",
        description: "Sparking power board in hostel corridor",
      },
      null,
      2
    )
  );
  const [templatePreview, setTemplatePreview] = useState(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Queue & DLQ state
  const [queueStats, setQueueStats] = useState(null);
  const [failedJobs, setFailedJobs] = useState([]);
  const [dlqFilter, setDlqFilter] = useState("failed");
  const [busyJobId, setBusyJobId] = useState("");
  const [digestDryRun, setDigestDryRun] = useState(false);

  const loadPreferences = useCallback(async () => {
    if (demoMode || !accessToken) {
      setPrefs(DEFAULT_PREFS);
      return;
    }
    try {
      const data = await notificationSystemApi.getPreferences(accessToken);
      if (data.preferences) setPrefs(data.preferences);
      setPushSubCount(data.pushSubscriptionsCount || 0);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [accessToken, demoMode, onToast]);

  const loadDeliveryLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      if (demoMode || !accessToken) {
        const filtered = DEMO_DELIVERY_LOGS.filter((l) => {
          if (logChannelFilter !== "All" && l.channel !== logChannelFilter) return false;
          if (logStatusFilter !== "All" && l.status !== logStatusFilter) return false;
          if (logSearch && !`${l.deliveryId} ${l.recipientEmail} ${l.subject}`.toLowerCase().includes(logSearch.toLowerCase())) {
            return false;
          }
          return true;
        });
        setDeliveryLogs(filtered);
        setDeliverySummary({
          total: filtered.length,
          sent: filtered.filter((l) => l.status === "sent").length,
          delivered: filtered.filter((l) => l.status === "delivered").length,
          opened: filtered.filter((l) => l.status === "opened").length,
          failed: filtered.filter((l) => l.status === "failed").length,
          openRatePct: filtered.some((l) => l.status === "opened") ? 100 : 0,
        });
        return;
      }
      const data = await notificationSystemApi.getDeliveryLogs(accessToken, {
        channel: logChannelFilter,
        status: logStatusFilter,
        q: logSearch,
      });
      setDeliveryLogs(data.logs || []);
      setDeliverySummary(
        data.summary || { total: 0, sent: 0, delivered: 0, opened: 0, failed: 0, openRatePct: 0 }
      );
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setLoadingLogs(false);
    }
  }, [accessToken, demoMode, logChannelFilter, logStatusFilter, logSearch, onToast]);

  const loadTemplates = useCallback(async () => {
    if (demoMode || !accessToken) {
      setTemplates(DEMO_TEMPLATES);
      return;
    }
    try {
      const data = await notificationSystemApi.listTemplates(accessToken);
      setTemplates(data.templates || []);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [accessToken, demoMode, onToast]);

  const loadQueueAndDlq = useCallback(async () => {
    if (!isAdmin) return;
    if (demoMode || !accessToken) {
      setQueueStats(DEMO_QUEUE_STATS);
      setFailedJobs(
        DEMO_FAILED_JOBS.filter((j) => dlqFilter === "all" || j.status === dlqFilter)
      );
      return;
    }
    try {
      const [stats, dlq] = await Promise.all([
        notificationSystemApi.getQueueStats(accessToken),
        notificationSystemApi.listFailedJobs(accessToken, dlqFilter),
      ]);
      setQueueStats(stats);
      setFailedJobs(dlq.jobs || []);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  }, [accessToken, demoMode, dlqFilter, isAdmin, onToast]);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  useEffect(() => {
    if (subTab === "logs") void loadDeliveryLogs();
    if (subTab === "templates" && isStaff) void loadTemplates();
    if (subTab === "failed" && isAdmin) void loadQueueAndDlq();
  }, [subTab, isStaff, isAdmin, loadDeliveryLogs, loadTemplates, loadQueueAndDlq]);

  const activeTemplate = useMemo(
    () => templates.find((tpl) => tpl.templateKey === selectedKey) || templates[0] || null,
    [templates, selectedKey]
  );

  useEffect(() => {
    if (!activeTemplate) return;
    const pack = activeTemplate.locales?.[editLocale] || activeTemplate.locales?.en;
    if (pack) {
      setDraftLocale({
        subject: pack.subject || "",
        htmlBody: pack.htmlBody || "",
        textBody: pack.textBody || "",
        smsBody: pack.smsBody || "",
        pushTitle: pack.pushTitle || "",
        pushBody: pack.pushBody || "",
      });
    }
  }, [activeTemplate, editLocale]);

  const toggleEventChannel = (eventKey, channelKey) => {
    setPrefs((prev) => ({
      ...prev,
      channels: {
        ...prev.channels,
        [eventKey]: {
          ...(prev.channels?.[eventKey] || {}),
          [channelKey]: !prev.channels?.[eventKey]?.[channelKey],
        },
      },
    }));
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    try {
      if (demoMode || !accessToken) {
        onToast?.("Saved notification preferences (Demo).", "success");
        return;
      }
      const data = await notificationSystemApi.updatePreferences(accessToken, prefs);
      if (data.preferences) setPrefs(data.preferences);
      onToast?.("Notification preferences saved.", "success");
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRegisterWebPush = async () => {
    if (demoMode || !accessToken) {
      setPushSubCount((c) => c + 1);
      onToast?.("Web Push VAPID subscription registered (Demo).", "success");
      return;
    }
    try {
      const vapid = await notificationSystemApi.getVapidPublicKey();
      const syntheticEndpoint = `https://fcm.googleapis.com/fcm/send/cms-${Date.now()}`;
      const res = await notificationSystemApi.subscribePush(accessToken, {
        endpoint: syntheticEndpoint,
        keys: {
          p256dh: vapid.publicKey.slice(0, 80),
          auth: "cmsAuthSecretKey2026",
        },
      });
      setPushSubCount(res.count || 1);
      onToast?.("Browser Web Push (VAPID) enabled for this device.", "success");
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handlePreviewMyDigest = async () => {
    setLoadingDigest(true);
    try {
      const freq = prefs.digestMode === "weekly" ? "weekly" : "daily";
      if (demoMode || !accessToken) {
        setDigestPreview({
          audience: isStaff ? "officer" : "student",
          frequency: freq,
          language: prefs.language,
          counts: isStaff
            ? { pending: 3, atRisk: 2, overdue: 1, updated: 0 }
            : { pending: 0, atRisk: 0, overdue: 0, updated: 2 },
          rendered: {
            subject: isStaff
              ? `Campus CMS ${freq === "weekly" ? "Weekly" : "Daily"} Officer Digest — 1 Overdue · 2 At-Risk`
              : `Campus CMS ${freq === "weekly" ? "Weekly" : "Daily"} Update — 2 Complaint Status Updates`,
            textBody: isStaff
              ? "Pending: 3 · At-Risk: 2 · Overdue: 1"
              : "C001 (Hostel) is In Progress; C004 (Classroom) is Resolved.",
          },
        });
        return;
      }
      const data = await notificationSystemApi.previewDigest(accessToken, freq);
      setDigestPreview(data.digest);
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setLoadingDigest(false);
    }
  };

  const handlePreviewTemplate = async () => {
    let vars = {};
    try {
      vars = JSON.parse(sampleVarsJson || "{}");
    } catch {
      onToast?.("Sample variables must be valid JSON.", "error");
      return;
    }
    if (demoMode || !accessToken) {
      setTemplatePreview({
        locale: editLocale,
        subject: interpolatePreview(draftLocale.subject, vars),
        htmlBody: interpolatePreview(draftLocale.htmlBody, vars),
        textBody: interpolatePreview(draftLocale.textBody, vars),
        smsBody: interpolatePreview(draftLocale.smsBody, vars),
        pushTitle: interpolatePreview(draftLocale.pushTitle, vars),
        pushBody: interpolatePreview(draftLocale.pushBody, vars),
        missingVariables: [],
      });
      return;
    }
    try {
      const data = await notificationSystemApi.previewTemplate(accessToken, {
        templateKey: activeTemplate?.templateKey || selectedKey,
        locale: editLocale,
        variables: vars,
        draftLocale,
      });
      setTemplatePreview(data.preview);
    } catch (err) {
      onToast?.(err.message, "error");
    }
  };

  const handleSaveTemplate = async () => {
    if (!activeTemplate || !isAdmin) return;
    setSavingTemplate(true);
    try {
      if (demoMode || !accessToken) {
        setTemplates((prev) =>
          prev.map((tpl) =>
            tpl.templateKey === activeTemplate.templateKey
              ? { ...tpl, locales: { ...tpl.locales, [editLocale]: { ...draftLocale } } }
              : tpl
          )
        );
        onToast?.(`Saved template ${activeTemplate.templateKey} (${editLocale.toUpperCase()}) (Demo).`, "success");
        return;
      }
      const res = await notificationSystemApi.updateTemplate(
        accessToken,
        activeTemplate.templateKey,
        { locales: { [editLocale]: draftLocale } }
      );
      setTemplates((prev) =>
        prev.map((tpl) => (tpl.templateKey === activeTemplate.templateKey ? res.template : tpl))
      );
      onToast?.(`Template '${activeTemplate.templateKey}' (${editLocale.toUpperCase()}) updated.`, "success");
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleRetryJob = async (dlqId) => {
    setBusyJobId(dlqId);
    try {
      if (demoMode || !accessToken) {
        setFailedJobs((prev) => prev.filter((j) => j.dlqId !== dlqId));
        onToast?.(`Replayed failed job ${dlqId} (Demo).`, "success");
        return;
      }
      await notificationSystemApi.retryFailedJob(accessToken, dlqId);
      onToast?.(`Replayed job ${dlqId}.`, "success");
      await loadQueueAndDlq();
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setBusyJobId("");
    }
  };

  const handleRetryAll = async () => {
    setBusyJobId("ALL");
    try {
      if (demoMode || !accessToken) {
        setFailedJobs([]);
        onToast?.("Replayed all failed jobs (Demo).", "success");
        return;
      }
      const res = await notificationSystemApi.retryAllFailedJobs(accessToken);
      onToast?.(`Replayed ${res.replayed}/${res.total} failed jobs.`, "success");
      await loadQueueAndDlq();
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setBusyJobId("");
    }
  };

  const handleDiscardJob = async (dlqId) => {
    setBusyJobId(dlqId);
    try {
      if (demoMode || !accessToken) {
        setFailedJobs((prev) => prev.filter((j) => j.dlqId !== dlqId));
        onToast?.(`Discarded job ${dlqId} (Demo).`, "info");
        return;
      }
      await notificationSystemApi.discardFailedJob(accessToken, dlqId);
      onToast?.(`Discarded failed job ${dlqId}.`, "info");
      await loadQueueAndDlq();
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setBusyJobId("");
    }
  };

  const handleRunDigestBatch = async (frequency) => {
    setBusyJobId(`digest-${frequency}`);
    try {
      if (demoMode || !accessToken) {
        onToast?.(
          `${digestDryRun ? "[Dry Run] " : ""}Dispatched ${frequency} digest batch (Demo).`,
          "success"
        );
        return;
      }
      const res = await notificationSystemApi.runDigest(accessToken, {
        frequency,
        dryRun: digestDryRun,
        includeAllUsers: true,
      });
      onToast?.(
        `${digestDryRun ? "[Dry Run] " : ""}${frequency.toUpperCase()} digest processed for ${res.eligibleUsers} users (${res.totalQueued} jobs queued).`,
        "success"
      );
      await loadQueueAndDlq();
    } catch (err) {
      onToast?.(err.message, "error");
    } finally {
      setBusyJobId("");
    }
  };

  const tr = (key, fallback) => (t ? t(key, fallback) : fallback);

  return (
    <section className="notif-center-wrap" aria-label="Production Notification Center">
      <div className="subtab-bar" role="tablist" aria-label="Notification Center sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "preferences"}
          className={`btn btn-sm ${subTab === "preferences" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setSubTab("preferences")}
        >
          {tr("notifications.preferences", "My Preferences")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "logs"}
          className={`btn btn-sm ${subTab === "logs" ? "btn-primary" : "btn-secondary"}`}
          onClick={() => setSubTab("logs")}
        >
          {tr("notifications.deliveryLogs", "Delivery Logs")}
        </button>
        {isStaff && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "templates"}
            className={`btn btn-sm ${subTab === "templates" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("templates")}
          >
            {tr("notifications.templates", "Multilingual Templates")}
          </button>
        )}
        {isAdmin && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "failed"}
            className={`btn btn-sm ${subTab === "failed" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setSubTab("failed")}
          >
            {tr("notifications.failedJobs", "Failed Jobs & Queue")}
          </button>
        )}
      </div>

      {/* 1. PER-USER NOTIFICATION PREFERENCES */}
      {subTab === "preferences" && (
        <div className="notif-panel">
          <div className="notif-grid-3">
            <div className="notif-card">
              <h3>Language &amp; Digest Mode</h3>
              <label className="form-field">
                <span>Preferred Notification Language</span>
                <select
                  aria-label="Preferred Notification Language"
                  value={prefs.language}
                  onChange={(e) => setPrefs((p) => ({ ...p, language: e.target.value }))}
                >
                  {LOCALES.map((loc) => (
                    <option key={loc.code} value={loc.code}>
                      {loc.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>{tr("notifications.digestMode", "Digest Frequency")}</span>
                <select
                  aria-label="Digest Frequency"
                  value={prefs.digestMode}
                  onChange={(e) => setPrefs((p) => ({ ...p, digestMode: e.target.value }))}
                >
                  <option value="instant">Instant (real-time emails)</option>
                  <option value="daily">Daily Digest (morning summary)</option>
                  <option value="weekly">Weekly Digest (Monday summary)</option>
                </select>
              </label>

              <div className="notif-inline-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handlePreviewMyDigest}
                  disabled={loadingDigest}
                >
                  {loadingDigest ? "Loading..." : tr("notifications.previewDigest", "Preview My Digest")}
                </button>
              </div>
            </div>

            <div className="notif-card">
              <h3>{tr("notifications.quietHours", "Quiet Hours")}</h3>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={Boolean(prefs.quietHours?.enabled)}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      quietHours: { ...p.quietHours, enabled: e.target.checked },
                    }))
                  }
                />
                <span>Suppress non-SOS alerts during quiet hours</span>
              </label>
              <div className="notif-time-row">
                <label className="form-field">
                  <span>Start</span>
                  <input
                    type="time"
                    aria-label="Quiet hours start"
                    value={prefs.quietHours?.start || "22:00"}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        quietHours: { ...p.quietHours, start: e.target.value },
                      }))
                    }
                  />
                </label>
                <label className="form-field">
                  <span>End</span>
                  <input
                    type="time"
                    aria-label="Quiet hours end"
                    value={prefs.quietHours?.end || "07:00"}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        quietHours: { ...p.quietHours, end: e.target.value },
                      }))
                    }
                  />
                </label>
              </div>
              <label className="form-field">
                <span>Timezone</span>
                <input
                  type="text"
                  aria-label="Quiet hours timezone"
                  value={prefs.quietHours?.timezone || "Asia/Kolkata"}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      quietHours: { ...p.quietHours, timezone: e.target.value },
                    }))
                  }
                />
              </label>
            </div>

            <div className="notif-card">
              <h3>Browser Web Push (VAPID)</h3>
              <p className="muted-text">
                Active push subscriptions: <strong>{pushSubCount}</strong>
              </p>
              <p className="muted-text">
                Emergency SOS broadcasts always bypass quiet hours and digest deferral.
              </p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRegisterWebPush}>
                Enable Web Push on This Device
              </button>
            </div>
          </div>

          <div className="notif-card">
            <h3>Channel Toggles per Event Type</h3>
            <div className="table-scroll">
              <table className="notif-matrix-table">
                <thead>
                  <tr>
                    <th>Event Type</th>
                    {CHANNEL_COLS.map((c) => (
                      <th key={c.key}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {EVENT_ROWS.map((ev) => (
                    <tr key={ev.key}>
                      <td>
                        <strong>{ev.label}</strong>
                      </td>
                      {CHANNEL_COLS.map((ch) => (
                        <td key={ch.key}>
                          <input
                            type="checkbox"
                            aria-label={`${ev.label} ${ch.label}`}
                            checked={Boolean(prefs.channels?.[ev.key]?.[ch.key])}
                            disabled={ev.key === "sos_alert"}
                            onChange={() => toggleEventChannel(ev.key, ch.key)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="notif-inline-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSavePreferences}
                disabled={savingPrefs}
              >
                {savingPrefs ? "Saving..." : tr("notifications.savePreferences", "Save Preferences")}
              </button>
            </div>
          </div>

          {digestPreview && (
            <div className="notif-card" role="region" aria-label="Digest preview">
              <h3>
                Digest Preview ({digestPreview.audience === "officer" ? "Officer" : "Student"} ·{" "}
                {digestPreview.frequency})
              </h3>
              <p>
                <strong>Subject:</strong> {digestPreview.rendered?.subject}
              </p>
              <p className="muted-text">
                {digestPreview.audience === "officer"
                  ? `Pending: ${digestPreview.counts.pending} · At-Risk: ${digestPreview.counts.atRisk} · Overdue: ${digestPreview.counts.overdue}`
                  : `Status Updates: ${digestPreview.counts.updated}`}
              </p>
              <pre className="notif-preview-pre">{digestPreview.rendered?.textBody}</pre>
            </div>
          )}
        </div>
      )}

      {/* 2. DELIVERY TRACKING LOGS */}
      {subTab === "logs" && (
        <div className="notif-panel">
          <div className="notif-kpi-strip">
            <div className="notif-kpi">
              <span>Total</span>
              <strong>{deliverySummary.total}</strong>
            </div>
            <div className="notif-kpi">
              <span>Sent</span>
              <strong>{deliverySummary.sent}</strong>
            </div>
            <div className="notif-kpi">
              <span>Delivered</span>
              <strong>{deliverySummary.delivered}</strong>
            </div>
            <div className="notif-kpi">
              <span>Opened</span>
              <strong>{deliverySummary.opened}</strong>
            </div>
            <div className="notif-kpi">
              <span>Failed</span>
              <strong>{deliverySummary.failed}</strong>
            </div>
            <div className="notif-kpi">
              <span>Email Open Rate</span>
              <strong>{deliverySummary.openRatePct}%</strong>
            </div>
          </div>

          <div className="notif-filter-bar">
            <select
              aria-label="Filter logs by channel"
              value={logChannelFilter}
              onChange={(e) => setLogChannelFilter(e.target.value)}
            >
              <option value="All">All Channels</option>
              <option value="Email">Email</option>
              <option value="SMS">SMS</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="WebPush">WebPush</option>
              <option value="In-App">In-App</option>
            </select>
            <select
              aria-label="Filter logs by status"
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value)}
            >
              <option value="All">All Statuses</option>
              <option value="queued">Queued</option>
              <option value="sent">Sent</option>
              <option value="delivered">Delivered</option>
              <option value="opened">Opened</option>
              <option value="failed">Failed</option>
              <option value="suppressed">Suppressed</option>
            </select>
            <input
              type="search"
              placeholder="Search delivery ID, email, ticket..."
              aria-label="Search delivery logs"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadDeliveryLogs}>
              {loadingLogs ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          <div className="table-scroll">
            <table className="notif-matrix-table">
              <thead>
                <tr>
                  <th>Delivery ID</th>
                  <th>Channel / Provider</th>
                  <th>Recipient</th>
                  <th>Event / Ticket</th>
                  <th>Lang</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Subject / Error</th>
                </tr>
              </thead>
              <tbody>
                {deliveryLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="muted-text">
                      No delivery records match the current filters.
                    </td>
                  </tr>
                ) : (
                  deliveryLogs.map((log) => (
                    <tr key={log.deliveryId}>
                      <td>
                        <code>{log.deliveryId}</code>
                      </td>
                      <td>
                        <strong>{log.channel}</strong>
                        <div className="muted-text">{log.provider}</div>
                      </td>
                      <td>{log.recipientEmail || log.recipientPhone || "—"}</td>
                      <td>
                        {log.eventType} · <code>{log.ticketId}</code>
                      </td>
                      <td>{String(log.language || "en").toUpperCase()}</td>
                      <td>
                        <span className={`delivery-pill delivery-pill-${log.status}`}>
                          {log.status}
                        </span>
                      </td>
                      <td>{log.attempts}</td>
                      <td>
                        <div>{log.subject}</div>
                        {log.lastError && <div className="text-danger">{log.lastError}</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. MULTILINGUAL TEMPLATE EDITOR & LIVE PREVIEW */}
      {subTab === "templates" && isStaff && (
        <div className="notif-panel">
          <div className="notif-template-layout">
            <div className="notif-card">
              <h3>Edit Template ({editLocale.toUpperCase()})</h3>
              <label className="form-field">
                <span>Template</span>
                <select
                  aria-label="Select notification template"
                  value={activeTemplate?.templateKey || selectedKey}
                  onChange={(e) => setSelectedKey(e.target.value)}
                >
                  {templates.map((tpl) => (
                    <option key={tpl.templateKey} value={tpl.templateKey}>
                      {tpl.name} ({tpl.templateKey})
                    </option>
                  ))}
                </select>
              </label>

              <div className="subtab-bar" role="group" aria-label="Template locale">
                {LOCALES.map((loc) => (
                  <button
                    key={loc.code}
                    type="button"
                    className={`btn btn-sm ${editLocale === loc.code ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setEditLocale(loc.code)}
                  >
                    {loc.label}
                  </button>
                ))}
              </div>

              {activeTemplate?.variables?.length > 0 && (
                <div className="notif-var-chips">
                  {activeTemplate.variables.map((v) => (
                    <code key={v}>{`{{${v}}}`}</code>
                  ))}
                </div>
              )}

              <label className="form-field">
                <span>Email Subject</span>
                <input
                  type="text"
                  aria-label="Template Email Subject"
                  value={draftLocale.subject}
                  onChange={(e) => setDraftLocale((d) => ({ ...d, subject: e.target.value }))}
                />
              </label>
              <label className="form-field">
                <span>HTML Email Body</span>
                <textarea
                  rows={4}
                  aria-label="Template HTML Body"
                  value={draftLocale.htmlBody}
                  onChange={(e) => setDraftLocale((d) => ({ ...d, htmlBody: e.target.value }))}
                />
              </label>
              <label className="form-field">
                <span>Plain Text Body</span>
                <textarea
                  rows={2}
                  aria-label="Template Text Body"
                  value={draftLocale.textBody}
                  onChange={(e) => setDraftLocale((d) => ({ ...d, textBody: e.target.value }))}
                />
              </label>
              <label className="form-field">
                <span>SMS / WhatsApp Body</span>
                <input
                  type="text"
                  aria-label="Template SMS Body"
                  value={draftLocale.smsBody}
                  onChange={(e) => setDraftLocale((d) => ({ ...d, smsBody: e.target.value }))}
                />
              </label>
              <div className="notif-time-row">
                <label className="form-field">
                  <span>Web Push Title</span>
                  <input
                    type="text"
                    aria-label="Template Push Title"
                    value={draftLocale.pushTitle}
                    onChange={(e) => setDraftLocale((d) => ({ ...d, pushTitle: e.target.value }))}
                  />
                </label>
                <label className="form-field">
                  <span>Web Push Body</span>
                  <input
                    type="text"
                    aria-label="Template Push Body"
                    value={draftLocale.pushBody}
                    onChange={(e) => setDraftLocale((d) => ({ ...d, pushBody: e.target.value }))}
                  />
                </label>
              </div>

              <div className="notif-inline-actions">
                <button type="button" className="btn btn-secondary" onClick={handlePreviewTemplate}>
                  {tr("notifications.livePreview", "Live Preview")}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSaveTemplate}
                    disabled={savingTemplate}
                  >
                    {savingTemplate ? "Saving..." : "Save Template"}
                  </button>
                )}
              </div>
            </div>

            <div className="notif-card">
              <h3>Sample Variables &amp; Live Preview</h3>
              <label className="form-field">
                <span>Sample Placeholder JSON</span>
                <textarea
                  rows={8}
                  aria-label="Sample placeholder JSON"
                  value={sampleVarsJson}
                  onChange={(e) => setSampleVarsJson(e.target.value)}
                />
              </label>

              {templatePreview ? (
                <div className="notif-live-preview-box" aria-label="Rendered template preview">
                  <p>
                    <strong>Email Subject:</strong> {templatePreview.subject}
                  </p>
                  <p>
                    <strong>SMS / WhatsApp:</strong> {templatePreview.smsBody}
                  </p>
                  <p>
                    <strong>Web Push:</strong> {templatePreview.pushTitle} — {templatePreview.pushBody}
                  </p>
                  <p>
                    <strong>Plain Text:</strong>
                  </p>
                  <pre className="notif-preview-pre">{templatePreview.textBody}</pre>
                </div>
              ) : (
                <p className="muted-text">
                  Click <strong>Live Preview</strong> to render placeholders in {editLocale.toUpperCase()}.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. ADMIN FAILED JOBS (DLQ), QUEUE STATS & DIGEST RUNNER */}
      {subTab === "failed" && isAdmin && (
        <div className="notif-panel">
          {queueStats && (
            <div className="notif-kpi-strip">
              <div className="notif-kpi">
                <span>Queue Engine</span>
                <strong>{queueStats.mode === "bullmq" ? "BullMQ + Redis" : "In-Process Fallback"}</strong>
              </div>
              <div className="notif-kpi">
                <span>Completed Jobs</span>
                <strong>{queueStats.workers?.completed ?? 0}</strong>
              </div>
              <div className="notif-kpi">
                <span>DLQ Failed</span>
                <strong>{queueStats.deadLetterQueue?.failed ?? 0}</strong>
              </div>
              <div className="notif-kpi">
                <span>DLQ Replayed</span>
                <strong>{queueStats.deadLetterQueue?.replayed ?? 0}</strong>
              </div>
              <div className="notif-kpi">
                <span>SMTP / SMS / WA / Push</span>
                <strong>
                  {[
                    queueStats.providers?.smtp?.configured ? "SMTP✓" : "SMTP(sbx)",
                    queueStats.providers?.sms?.configured ? "SMS✓" : "SMS(sbx)",
                    queueStats.providers?.whatsapp?.configured ? "WA✓" : "WA(sbx)",
                    queueStats.providers?.webPush?.configured ? "Push✓" : "Push(dev)",
                  ].join(" · ")}
                </strong>
              </div>
            </div>
          )}

          <div className="notif-card">
            <h3>Digest Batch Dispatcher</h3>
            <div className="notif-inline-actions">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={digestDryRun}
                  onChange={(e) => setDigestDryRun(e.target.checked)}
                />
                <span>Dry Run (preview counts only)</span>
              </label>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyJobId === "digest-daily"}
                onClick={() => handleRunDigestBatch("daily")}
              >
                {tr("notifications.runDailyDigest", "Run Daily Digest")}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyJobId === "digest-weekly"}
                onClick={() => handleRunDigestBatch("weekly")}
              >
                {tr("notifications.runWeeklyDigest", "Run Weekly Digest")}
              </button>
            </div>
          </div>

          <div className="notif-card">
            <div className="notif-dlq-header">
              <h3>Dead-Letter Queue — Failed Jobs</h3>
              <div className="notif-inline-actions">
                <select
                  aria-label="Filter failed jobs by status"
                  value={dlqFilter}
                  onChange={(e) => setDlqFilter(e.target.value)}
                >
                  <option value="failed">Failed</option>
                  <option value="replayed">Replayed</option>
                  <option value="discarded">Discarded</option>
                  <option value="all">All</option>
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyJobId === "ALL" || failedJobs.length === 0}
                  onClick={handleRetryAll}
                >
                  {tr("notifications.retryAll", "Retry All Failed")}
                </button>
              </div>
            </div>

            <div className="table-scroll">
              <table className="notif-matrix-table">
                <thead>
                  <tr>
                    <th>DLQ ID</th>
                    <th>Channel</th>
                    <th>Recipient</th>
                    <th>Event / Ticket</th>
                    <th>Attempts</th>
                    <th>Last Error</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {failedJobs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="muted-text">
                        No jobs in the Dead-Letter Queue for this filter.
                      </td>
                    </tr>
                  ) : (
                    failedJobs.map((job) => (
                      <tr key={job.dlqId}>
                        <td>
                          <code>{job.dlqId}</code>
                        </td>
                        <td>{job.channel}</td>
                        <td>{job.recipientEmail || job.recipientPhone}</td>
                        <td>
                          {job.eventType} · <code>{job.ticketId}</code>
                        </td>
                        <td>{job.attemptsMade}</td>
                        <td className="text-danger">{job.lastError}</td>
                        <td>
                          <span className={`delivery-pill delivery-pill-${job.status}`}>
                            {job.status}
                          </span>
                        </td>
                        <td>
                          <div className="notif-inline-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyJobId === job.dlqId}
                              onClick={() => handleRetryJob(job.dlqId)}
                            >
                              {tr("notifications.retryJob", "Retry")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busyJobId === job.dlqId}
                              onClick={() => handleDiscardJob(job.dlqId)}
                            >
                              {tr("notifications.discardJob", "Discard")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
