import { API_BASE_URL } from "../constants/complaints.js";

function buildHeaders(accessToken, json = true) {
  const headers = {};
  if (json) headers["Content-Type"] = "application/json";
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return headers;
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detailSummary =
      Array.isArray(data.details) && data.details.length > 0 && data.details[0]?.message
        ? data.details[0].message
        : "";
    const err = new Error(
      data.message || detailSummary || `Request failed (${response.status})`
    );
    err.status = response.status;
    err.code = data.code || "REQUEST_ERROR";
    err.details = Array.isArray(data.details) ? data.details : [];
    err.serverState = data.serverState || null;
    err.requestId = response.headers.get("X-Request-Id") || "";
    throw err;
  }
  return data;
}

export async function fetchDashboardBundle({ accessToken, role, signal }) {
  const headers = buildHeaders(accessToken, false);

  const [cRes, kbRes, notifRes, cfgRes, predRes] = await Promise.all([
    fetch(`${API_BASE_URL}/api/complaints`, { headers, signal }),
    fetch(`${API_BASE_URL}/api/kb`, { signal }).catch(() => null),
    accessToken
      ? fetch(`${API_BASE_URL}/api/notifications`, { headers, signal }).catch(() => null)
      : Promise.resolve(null),
    fetch(`${API_BASE_URL}/api/config`, { headers, signal }).catch(() => null),
    fetch(`${API_BASE_URL}/api/ai/predictions`, { signal }).catch(() => null),
  ]);

  if (!cRes.ok) {
    const errData = await cRes.json().catch(() => ({}));
    throw new Error(errData.message || "Failed to fetch complaints");
  }

  const complaints = await cRes.json();
  const kbArticles = kbRes?.ok ? await kbRes.json() : null;
  const notifications = notifRes?.ok ? await notifRes.json() : null;
  const config = cfgRes?.ok ? await cfgRes.json() : null;
  const predictions = predRes?.ok ? await predRes.json() : null;

  let users = null;
  let auditLogs = null;
  if (
    accessToken &&
    ["Administrator", "Super Administrator", "HOD", "Department Coordinator"].includes(role)
  ) {
    const [uRes, aRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/admin/users`, { headers, signal }).catch(() => null),
      ["Administrator", "Super Administrator", "HOD"].includes(role)
        ? fetch(`${API_BASE_URL}/api/admin/audit-logs`, { headers, signal }).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (uRes?.ok) users = await uRes.json();
    if (aRes?.ok) auditLogs = await aRes.json();
  }

  return {
    complaints: Array.isArray(complaints) ? complaints : [],
    kbArticles,
    notifications,
    config,
    predictions,
    users,
    auditLogs,
  };
}

export const authApi = {
  login: (creds) =>
    requestJson("/api/auth/login", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(creds),
    }),
  register: (payload) =>
    requestJson("/api/auth/register", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(payload),
    }),
  logout: (accessToken, refreshToken) =>
    fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {}),
  ssoLogin: (provider, email, name) =>
    requestJson("/api/auth/sso", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify({ provider, email, name }),
    }),
  setup2fa: (accessToken) =>
    requestJson("/api/auth/2fa/setup", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  verify2fa: (accessToken, code) =>
    requestJson("/api/auth/2fa/verify", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ code }),
    }),
  disable2fa: (accessToken) =>
    requestJson("/api/auth/2fa/disable", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  getSessions: (accessToken) =>
    requestJson("/api/auth/sessions", {
      headers: buildHeaders(accessToken, false),
    }),
  revokeSession: (accessToken, sessionId) =>
    requestJson(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
};

export const complaintsApi = {
  create: (accessToken, payload) =>
    requestJson("/api/complaints", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  update: (accessToken, id, payload) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  remove: (accessToken, id) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  bulkStatus: (accessToken, complaint_ids, status) =>
    requestJson("/api/complaints/bulk-status", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ complaint_ids, status }),
    }),
  bulkDelete: (accessToken, complaint_ids) =>
    requestJson("/api/complaints/bulk-delete", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ complaint_ids }),
    }),
  addComment: (accessToken, id, payload) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/comments`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  upvote: (accessToken, id) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/upvote`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  reopen: (accessToken, id, reason) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/reopen`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ reason }),
    }),
  approval: (accessToken, id, payload) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/approval`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  survey: (accessToken, id, payload) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/survey`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  track: async (ticketKey) => {
    try {
      return await requestJson(
        `/api/complaints/track/${encodeURIComponent(ticketKey)}`
      );
    } catch {
      return null;
    }
  },
};

export const kbApi = {
  voteHelpful: (id) =>
    requestJson(`/api/kb/${encodeURIComponent(id)}/helpful`, {
      method: "POST",
    }),
  create: (accessToken, payload) =>
    requestJson("/api/kb", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const notificationsApi = {
  markAllRead: (accessToken) =>
    fetch(`${API_BASE_URL}/api/notifications/read-all`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }).catch(() => {}),
  sendTest: (accessToken, channel) =>
    requestJson("/api/notifications/test", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ channel }),
    }),
};

export const adminApi = {
  saveConfig: (accessToken, payload) =>
    requestJson("/api/admin/config", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateUser: (accessToken, id, payload) =>
    requestJson(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runScheduledReport: (accessToken) =>
    requestJson("/api/admin/reports/run", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  archive: (accessToken, retentionDays) =>
    requestJson("/api/admin/archive", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ retentionDays }),
    }),
  exportBackup: (accessToken) =>
    requestJson("/api/admin/backup", {
      headers: buildHeaders(accessToken, false),
    }),
  restoreBackup: (accessToken, payload) =>
    requestJson("/api/admin/restore", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  erpSync: (accessToken) =>
    requestJson("/api/admin/erp-sync", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  opsMetrics: (accessToken) =>
    requestJson("/api/ops/metrics", {
      headers: buildHeaders(accessToken, false),
    }),
  exportDrSnapshot: (accessToken) =>
    requestJson("/api/ops/backup", {
      headers: buildHeaders(accessToken, false),
    }),
  restoreDrSnapshot: (accessToken, snapshot) =>
    requestJson("/api/ops/restore", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(snapshot),
    }),
};

export const governanceApi = {
  triggerSos: (accessToken, payload) =>
    requestJson("/api/sos", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  chatbot: (message, options = {}) =>
    requestJson("/api/ai/chatbot", {
      method: "POST",
      headers: buildHeaders(options.accessToken || "", true),
      body: JSON.stringify({
        message,
        sessionId: options.sessionId,
        resetSession: Boolean(options.resetSession),
        stream: false,
      }),
    }),
  chatbotStream: async (payload, { onMeta, onToken, onDone, accessToken = "", signal } = {}) => {
    const response = await fetch(`${API_BASE_URL}/api/ai/chatbot`, {
      method: "POST",
      headers: {
        ...buildHeaders(accessToken, true),
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ ...payload, stream: true }),
      signal,
    });
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.message || `Chatbot stream failed (${response.status})`);
    }
    const contentType = response.headers?.get?.("content-type") || "";
    if (!contentType.includes("text/event-stream") || !response.body?.getReader) {
      const data = await response.json();
      onMeta?.(data);
      if (data.reply) onToken?.(data.reply);
      onDone?.(data);
      return data;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let currentEvent = "message";
    let finalPayload = null;

    const processLine = (line) => {
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
        return;
      }
      if (!line.startsWith("data:")) return;
      const raw = line.slice(5).trim();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (currentEvent === "meta") onMeta?.(parsed);
        else if (currentEvent === "token" && parsed.token) onToken?.(parsed.token);
        else if (currentEvent === "done") {
          finalPayload = parsed;
          onDone?.(parsed);
        }
      } catch {
        // Ignore partial SSE keepalive lines
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        for (const line of lines) processLine(line);
      }
      if (buffer.trim()) processLine(buffer);
    } finally {
      reader.releaseLock();
    }
    return finalPayload;
  },
  suggestReply: (accessToken, payload) =>
    requestJson("/api/ai/suggest-reply", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  aiStatus: () => requestJson("/api/ai/status"),
  reindexRag: (accessToken) =>
    requestJson("/api/ai/rag/reindex", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  inspectMedia: (payload) =>
    requestJson("/api/ai/inspect-media", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(payload),
    }),
  translate: (text, targetLang) =>
    requestJson("/api/ai/translate", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify({ text, targetLang }),
    }),
  parentConsent: (accessToken, id, enabled) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/parent-consent`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ enabled }),
    }),
  parentTrack: (ticketId, accessCode) =>
    requestJson(
      `/api/parent/track?ticketId=${encodeURIComponent(ticketId)}&accessCode=${encodeURIComponent(accessCode)}`
    ),
  addSubtask: (accessToken, id, title, assignee) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/subtasks`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ title, assignee }),
    }),
  updateSubtask: (accessToken, id, subId, status) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/subtasks/${encodeURIComponent(subId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ status }),
    }),
  eSignComplaint: (accessToken, id, statement) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/esign`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ statement }),
    }),
  aiSummary: (id) =>
    requestJson(`/api/complaints/${encodeURIComponent(id)}/ai-summary`, {
      method: "POST",
      headers: buildHeaders("", false),
    }),
  getAppointments: () => requestJson("/api/appointments"),
  createAppointment: (accessToken, payload) =>
    requestJson("/api/appointments", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateAppointment: (accessToken, id, payload) =>
    requestJson(`/api/appointments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getPolls: () => requestJson("/api/polls"),
  createPoll: (accessToken, payload) =>
    requestJson("/api/polls", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  votePoll: (id, optionIndex) =>
    requestJson(`/api/polls/${encodeURIComponent(id)}/vote`, {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify({ optionIndex }),
    }),
  getAssets: () => requestJson("/api/assets"),
  createAsset: (accessToken, payload) =>
    requestJson("/api/assets", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getBudgets: () => requestJson("/api/budgets"),
  createBudget: (accessToken, payload) =>
    requestJson("/api/budgets", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getCampuses: () => requestJson("/api/campuses"),
  createCampus: (accessToken, payload) =>
    requestJson("/api/campuses", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getComplianceReport: (framework) =>
    requestJson(`/api/compliance/report?framework=${encodeURIComponent(framework || "NAAC")}`),
  getStaffEvaluation: () => requestJson("/api/analytics/evaluation"),
};

export const triageApi = {
  getClusters: () => requestJson("/api/triage/clusters"),
  runClusters: (accessToken, payload = {}) =>
    requestJson("/api/triage/clusters/run", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  propagateCluster: (accessToken, clusterId, payload) =>
    requestJson(`/api/triage/clusters/${encodeURIComponent(clusterId)}/propagate`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  smartAssign: (accessToken, payload) =>
    requestJson("/api/triage/assign", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getAtRisk: (accessToken, horizonHours = 12, minProbability = 0.45) =>
    requestJson(
      `/api/triage/at-risk?horizonHours=${encodeURIComponent(horizonHours)}&minProbability=${encodeURIComponent(minProbability)}`,
      { headers: buildHeaders(accessToken, false) }
    ),
  rescore: (accessToken, payload = { apply: true }) =>
    requestJson("/api/triage/rescore", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getRules: (accessToken) =>
    requestJson("/api/triage/rules", { headers: buildHeaders(accessToken, false) }),
  createRule: (accessToken, payload) =>
    requestJson("/api/triage/rules", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateRule: (accessToken, ruleId, payload) =>
    requestJson(`/api/triage/rules/${encodeURIComponent(ruleId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteRule: (accessToken, ruleId) =>
    requestJson(`/api/triage/rules/${encodeURIComponent(ruleId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  simulateRule: (accessToken, payload) =>
    requestJson("/api/triage/rules/simulate", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  evaluateModels: (accessToken, horizonHours = 12) =>
    requestJson(`/api/triage/evaluate?horizonHours=${encodeURIComponent(horizonHours)}`, {
      headers: buildHeaders(accessToken, false),
    }),
};

export const notificationSystemApi = {
  getPreferences: (accessToken) =>
    requestJson("/api/notifications/preferences", {
      headers: buildHeaders(accessToken, false),
    }),
  updatePreferences: (accessToken, payload) =>
    requestJson("/api/notifications/preferences", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getVapidPublicKey: () => requestJson("/api/notifications/push/vapid-public-key"),
  subscribePush: (accessToken, payload) =>
    requestJson("/api/notifications/push/subscribe", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  unsubscribePush: (accessToken, endpoint) =>
    requestJson("/api/notifications/push/subscribe", {
      method: "DELETE",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ endpoint }),
    }),
  listTemplates: (accessToken) =>
    requestJson("/api/notifications/templates", {
      headers: buildHeaders(accessToken, false),
    }),
  createTemplate: (accessToken, payload) =>
    requestJson("/api/notifications/templates", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateTemplate: (accessToken, templateKey, payload) =>
    requestJson(`/api/notifications/templates/${encodeURIComponent(templateKey)}`, {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteTemplate: (accessToken, templateKey) =>
    requestJson(`/api/notifications/templates/${encodeURIComponent(templateKey)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  previewTemplate: (accessToken, payload) =>
    requestJson("/api/notifications/templates/preview", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getDeliveryLogs: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    if (params.channel && params.channel !== "All") sp.set("channel", params.channel);
    if (params.status && params.status !== "All") sp.set("status", params.status);
    if (params.eventType && params.eventType !== "All") sp.set("eventType", params.eventType);
    if (params.q) sp.set("q", params.q);
    if (params.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString();
    return requestJson(`/api/notifications/delivery-logs${qs ? `?${qs}` : ""}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  getQueueStats: (accessToken) =>
    requestJson("/api/notifications/queue/stats", {
      headers: buildHeaders(accessToken, false),
    }),
  listFailedJobs: (accessToken, status = "failed") =>
    requestJson(`/api/notifications/failed-jobs?status=${encodeURIComponent(status)}`, {
      headers: buildHeaders(accessToken, false),
    }),
  retryFailedJob: (accessToken, dlqId) =>
    requestJson(`/api/notifications/failed-jobs/${encodeURIComponent(dlqId)}/retry`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  retryAllFailedJobs: (accessToken) =>
    requestJson("/api/notifications/failed-jobs/retry-all", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  discardFailedJob: (accessToken, dlqId) =>
    requestJson(`/api/notifications/failed-jobs/${encodeURIComponent(dlqId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  previewDigest: (accessToken, frequency = "daily") =>
    requestJson(`/api/notifications/digests/preview?frequency=${encodeURIComponent(frequency)}`, {
      headers: buildHeaders(accessToken, false),
    }),
  runDigest: (accessToken, payload) =>
    requestJson("/api/notifications/digests/run", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  dispatch: (accessToken, payload) =>
    requestJson("/api/notifications/dispatch", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const collabApi = {
  getPresence: (accessToken, complaintId) =>
    requestJson(`/api/collab/tickets/${encodeURIComponent(complaintId)}/presence`, {
      headers: buildHeaders(accessToken, false),
    }),
  editComment: (accessToken, complaintId, commentId, message) =>
    requestJson(
      `/api/collab/tickets/${encodeURIComponent(complaintId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: "PATCH",
        headers: buildHeaders(accessToken, true),
        body: JSON.stringify({ message }),
      }
    ),
  deleteComment: (accessToken, complaintId, commentId) =>
    requestJson(
      `/api/collab/tickets/${encodeURIComponent(complaintId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: "DELETE",
        headers: buildHeaders(accessToken, false),
      }
    ),
  toggleReaction: (accessToken, complaintId, commentId, emoji) =>
    requestJson(
      `/api/collab/tickets/${encodeURIComponent(complaintId)}/comments/${encodeURIComponent(commentId)}/reactions`,
      {
        method: "POST",
        headers: buildHeaders(accessToken, true),
        body: JSON.stringify({ emoji }),
      }
    ),
  markRead: (accessToken, complaintId, lastCommentId) =>
    requestJson(`/api/collab/tickets/${encodeURIComponent(complaintId)}/read`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(lastCommentId ? { lastCommentId } : {}),
    }),
  getWatchers: (accessToken, complaintId) =>
    requestJson(`/api/collab/tickets/${encodeURIComponent(complaintId)}/watchers`, {
      headers: buildHeaders(accessToken, false),
    }),
  watchTicket: (accessToken, complaintId, notifyOn = "all") =>
    requestJson(`/api/collab/tickets/${encodeURIComponent(complaintId)}/watch`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ notifyOn }),
    }),
  unwatchTicket: (accessToken, complaintId) =>
    requestJson(`/api/collab/tickets/${encodeURIComponent(complaintId)}/watch`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  getMentionables: (accessToken) =>
    requestJson("/api/collab/mentionables", {
      headers: buildHeaders(accessToken, false),
    }),
  listCannedResponses: (accessToken) =>
    requestJson("/api/collab/canned-responses", {
      headers: buildHeaders(accessToken, false),
    }),
  createCannedResponse: (accessToken, payload) =>
    requestJson("/api/collab/canned-responses", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateCannedResponse: (accessToken, shortcut, payload) =>
    requestJson(`/api/collab/canned-responses/${encodeURIComponent(shortcut)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteCannedResponse: (accessToken, shortcut) =>
    requestJson(`/api/collab/canned-responses/${encodeURIComponent(shortcut)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
};

export const feedbackApi = {
  getSurveyTemplates: () => requestJson("/api/feedback/survey-templates"),
  updateSurveyTemplates: (accessToken, payload) =>
    requestJson("/api/feedback/survey-templates", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runSurveyReminders: (accessToken, payload = {}) =>
    requestJson("/api/feedback/survey-reminders/run", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getAnonymousCaptcha: () => requestJson("/api/feedback/anonymous/captcha"),
  submitAnonymous: (payload) =>
    requestJson("/api/feedback/anonymous/submit", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(payload),
    }),
  trackAnonymous: (token) =>
    requestJson(`/api/feedback/anonymous/track/${encodeURIComponent(token)}`),
  replyAnonymous: (token, message) =>
    requestJson(`/api/feedback/anonymous/reply/${encodeURIComponent(token)}`, {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify({ message }),
    }),
  getScorecards: (accessToken) =>
    requestJson("/api/feedback/scorecards", {
      headers: buildHeaders(accessToken, false),
    }),
  getRecognition: (accessToken = "") =>
    requestJson("/api/feedback/recognition", {
      headers: buildHeaders(accessToken, false),
    }),
  updatePrivacy: (accessToken, payload) =>
    requestJson("/api/feedback/privacy", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getYouSaidWeDid: (category = "All", limit = 24) => {
    const sp = new URLSearchParams();
    if (category && category !== "All") sp.set("category", category);
    if (limit) sp.set("limit", String(limit));
    const qs = sp.toString();
    return requestJson(`/api/feedback/you-said-we-did${qs ? `?${qs}` : ""}`);
  },
};

export const analyticsApi = {
  getDashboard: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") sp.set(k, String(v));
    });
    const qs = sp.toString();
    return requestJson(`/api/analytics/dashboard${qs ? `?${qs}` : ""}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  getForecast: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    if (params.category && params.category !== "All") sp.set("category", params.category);
    if (params.horizonDays) sp.set("horizonDays", String(params.horizonDays));
    if (params.historyDays) sp.set("historyDays", String(params.historyDays));
    const qs = sp.toString();
    return requestJson(`/api/analytics/forecast${qs ? `?${qs}` : ""}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  getDrilldown: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") sp.set(k, String(v));
    });
    const qs = sp.toString();
    return requestJson(`/api/analytics/drilldown${qs ? `?${qs}` : ""}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  runNlQuery: (accessToken, question) =>
    requestJson("/api/analytics/nl-query", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ question }),
    }),
  previewReport: (accessToken, payload) =>
    requestJson("/api/analytics/reports/preview", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listReports: (accessToken) =>
    requestJson("/api/analytics/reports", {
      headers: buildHeaders(accessToken, false),
    }),
  createReport: (accessToken, payload) =>
    requestJson("/api/analytics/reports", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateReport: (accessToken, reportId, payload) =>
    requestJson(`/api/analytics/reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteReport: (accessToken, reportId) =>
    requestJson(`/api/analytics/reports/${encodeURIComponent(reportId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  cloneReport: (accessToken, reportId, payload = {}) =>
    requestJson(`/api/analytics/reports/${encodeURIComponent(reportId)}/clone`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runReportSchedule: (accessToken, reportId, payload = {}) =>
    requestJson(`/api/analytics/reports/${encodeURIComponent(reportId)}/run-schedule`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getGrafanaDashboard: () => requestJson("/api/analytics/grafana-dashboard"),
  getPrometheusMetrics: async () => {
    const res = await fetch(`${API_BASE_URL}/api/analytics/prometheus`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },
};

export const securityApi = {
  listPasskeys: (accessToken) =>
    requestJson("/api/security/webauthn/credentials", {
      headers: buildHeaders(accessToken, false),
    }),
  getPasskeyRegisterOptions: (accessToken, authenticatorAttachment) =>
    requestJson("/api/security/webauthn/register/options", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(authenticatorAttachment ? { authenticatorAttachment } : {}),
    }),
  verifyPasskeyRegistration: (accessToken, payload) =>
    requestJson("/api/security/webauthn/register/verify", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deletePasskey: (accessToken, credentialId) =>
    requestJson(`/api/security/webauthn/credentials/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  getPasskeyLoginOptions: (email) =>
    requestJson("/api/security/webauthn/login/options", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(email ? { email } : {}),
    }),
  verifyPasskeyLogin: (payload) =>
    requestJson("/api/security/webauthn/login/verify", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(payload),
    }),
  getRbacRoles: (accessToken) =>
    requestJson("/api/security/rbac/roles", {
      headers: buildHeaders(accessToken, false),
    }),
  getMyPermissions: (accessToken) =>
    requestJson("/api/security/rbac/my-permissions", {
      headers: buildHeaders(accessToken, false),
    }),
  createRole: (accessToken, payload) =>
    requestJson("/api/security/rbac/roles", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateRole: (accessToken, roleName, payload) =>
    requestJson(`/api/security/rbac/roles/${encodeURIComponent(roleName)}`, {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteRole: (accessToken, roleName) =>
    requestJson(`/api/security/rbac/roles/${encodeURIComponent(roleName)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  verifyAuditChain: (accessToken) =>
    requestJson("/api/security/audit/verify", {
      headers: buildHeaders(accessToken, false),
    }),
  getEncryptionStatus: (accessToken) =>
    requestJson("/api/security/encryption/status", {
      headers: buildHeaders(accessToken, false),
    }),
  rotateEncryptionKey: (accessToken, payload) =>
    requestJson("/api/security/encryption/rotate", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  checkPasswordBreach: (password) =>
    requestJson("/api/security/password-breach-check", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify({ password }),
    }),
  getHeadersReview: (accessToken) =>
    requestJson("/api/security/headers-review", {
      headers: buildHeaders(accessToken, false),
    }),
  updateSecuritySettings: (accessToken, payload) =>
    requestJson("/api/security/settings", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const privacyApi = {
  getConsents: (accessToken) =>
    requestJson("/api/privacy/consents", {
      headers: buildHeaders(accessToken, false),
    }),
  recordConsent: (accessToken, payload) =>
    requestJson("/api/privacy/consents", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  exportMyData: (accessToken) =>
    requestJson("/api/privacy/export-my-data", {
      headers: buildHeaders(accessToken, false),
    }),
  listErasureRequests: (accessToken) =>
    requestJson("/api/privacy/erasure-requests", {
      headers: buildHeaders(accessToken, false),
    }),
  requestErasure: (accessToken, reason) =>
    requestJson("/api/privacy/erasure-requests", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ reason }),
    }),
  reviewErasure: (accessToken, requestId, decision, reviewNote = "") =>
    requestJson(`/api/privacy/erasure-requests/${encodeURIComponent(requestId)}/review`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ decision, reviewNote }),
    }),
  getRetention: (accessToken) =>
    requestJson("/api/privacy/retention", {
      headers: buildHeaders(accessToken, false),
    }),
  updateRetention: (accessToken, payload) =>
    requestJson("/api/privacy/retention", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runRetentionPurge: (accessToken, payload) =>
    requestJson("/api/privacy/retention/run", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const campusServicesApi = {
  search: (accessToken, q) =>
    requestJson(`/api/campus-services/search?q=${encodeURIComponent(q)}`, {
      headers: buildHeaders(accessToken, false),
    }),
  // Hostel
  listRooms: (accessToken) =>
    requestJson("/api/campus-services/hostel/rooms", { headers: buildHeaders(accessToken, false) }),
  createRoom: (accessToken, payload) =>
    requestJson("/api/campus-services/hostel/rooms", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  logRoomMaintenance: (accessToken, roomCode, payload) =>
    requestJson(`/api/campus-services/hostel/rooms/${encodeURIComponent(roomCode)}/maintenance`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listRoomChanges: (accessToken) =>
    requestJson("/api/campus-services/hostel/room-changes", { headers: buildHeaders(accessToken, false) }),
  requestRoomChange: (accessToken, payload) =>
    requestJson("/api/campus-services/hostel/room-changes", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  reviewRoomChange: (accessToken, id, decision, reviewNote = "") =>
    requestJson(`/api/campus-services/hostel/room-changes/${encodeURIComponent(id)}/review`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ decision, reviewNote }),
    }),
  listVisitors: (accessToken) =>
    requestJson("/api/campus-services/hostel/visitors", { headers: buildHeaders(accessToken, false) }),
  logVisitor: (accessToken, payload) =>
    requestJson("/api/campus-services/hostel/visitors", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  checkoutVisitor: (accessToken, id) =>
    requestJson(`/api/campus-services/hostel/visitors/${encodeURIComponent(id)}/checkout`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  listLeavePasses: (accessToken) =>
    requestJson("/api/campus-services/hostel/leave-passes", { headers: buildHeaders(accessToken, false) }),
  requestLeavePass: (accessToken, payload) =>
    requestJson("/api/campus-services/hostel/leave-passes", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  reviewLeavePass: (accessToken, id, decision, reviewNote = "") =>
    requestJson(`/api/campus-services/hostel/leave-passes/${encodeURIComponent(id)}/review`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ decision, reviewNote }),
    }),
  // Mess / Canteen
  listMessMenu: () => requestJson("/api/campus-services/mess/menu"),
  upsertMessMenu: (accessToken, payload) =>
    requestJson("/api/campus-services/mess/menu", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listMessRatings: () => requestJson("/api/campus-services/mess/ratings"),
  submitMessRating: (accessToken, payload) =>
    requestJson("/api/campus-services/mess/ratings", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listMessInspections: () => requestJson("/api/campus-services/mess/inspections"),
  submitMessInspection: (accessToken, payload) =>
    requestJson("/api/campus-services/mess/inspections", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getMessTrends: () => requestJson("/api/campus-services/mess/trends"),
  // Transport
  listBusRoutes: () => requestJson("/api/campus-services/transport/routes"),
  createBusRoute: (accessToken, payload) =>
    requestJson("/api/campus-services/transport/routes", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  reportBusDelay: (accessToken, routeCode, payload) =>
    requestJson(`/api/campus-services/transport/routes/${encodeURIComponent(routeCode)}/delay`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  reportBusIncident: (accessToken, routeCode, payload) =>
    requestJson(`/api/campus-services/transport/routes/${encodeURIComponent(routeCode)}/incidents`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  // Lost & Found
  uploadPhoto: async (accessToken, file) => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`${API_BASE_URL}/api/upload`, {
      method: "POST",
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  },
  listLostFound: () => requestJson("/api/campus-services/lost-found"),
  createLostFound: (accessToken, payload) =>
    requestJson("/api/campus-services/lost-found", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getLostFoundMatches: (id) =>
    requestJson(`/api/campus-services/lost-found/${encodeURIComponent(id)}/matches`),
  claimLostFound: (accessToken, id, claimProof) =>
    requestJson(`/api/campus-services/lost-found/${encodeURIComponent(id)}/claim`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ claimProof }),
    }),
  verifyLostFoundClaim: (accessToken, id, decision) =>
    requestJson(`/api/campus-services/lost-found/${encodeURIComponent(id)}/verify-claim`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ decision }),
    }),
  expireLostFound: (accessToken) =>
    requestJson("/api/campus-services/lost-found/expire", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  // Statutory Cells (Anti-Ragging / ICC / SC-ST)
  listStatutoryCases: (accessToken) =>
    requestJson("/api/campus-services/statutory/cases", { headers: buildHeaders(accessToken, false) }),
  fileStatutoryCase: (accessToken, payload) =>
    requestJson("/api/campus-services/statutory/cases", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateStatutoryCase: (accessToken, id, payload) =>
    requestJson(`/api/campus-services/statutory/cases/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  addStatutoryEvidence: (accessToken, id, payload) =>
    requestJson(`/api/campus-services/statutory/cases/${encodeURIComponent(id)}/evidence`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getStatutoryComplianceReport: (accessToken, cellType = "All") =>
    requestJson(
      `/api/campus-services/statutory/compliance-report?cellType=${encodeURIComponent(cellType)}`,
      { headers: buildHeaders(accessToken, false) }
    ),
};

export const iotAssetApi = {
  listDevices: () => requestJson("/api/iot/devices"),
  registerDevice: (accessToken, payload) =>
    requestJson("/api/iot/devices", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  ingestWebhook: (deviceApiKey, payload) =>
    requestJson("/api/iot/ingest/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Device-Api-Key": deviceApiKey,
      },
      body: JSON.stringify(payload),
    }),
  getDeviceTelemetry: (deviceId) =>
    requestJson(`/api/iot/devices/${encodeURIComponent(deviceId)}/telemetry`),
  listRules: () => requestJson("/api/iot/rules"),
  createRule: (accessToken, payload) =>
    requestJson("/api/iot/rules", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateRule: (accessToken, ruleId, payload) =>
    requestJson(`/api/iot/rules/${encodeURIComponent(ruleId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listWorkOrders: () => requestJson("/api/iot/work-orders"),
  generateDueWorkOrders: (accessToken) =>
    requestJson("/api/iot/work-orders/generate-due", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  completeWorkOrder: (accessToken, workOrderId, payload) =>
    requestJson(`/api/iot/work-orders/${encodeURIComponent(workOrderId)}/complete`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listSpareParts: () => requestJson("/api/iot/spare-parts"),
  createSparePart: (accessToken, payload) =>
    requestJson("/api/iot/spare-parts", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  consumeSparePart: (accessToken, sku, payload) =>
    requestJson(`/api/iot/spare-parts/${encodeURIComponent(sku)}/consume`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  restockSparePart: (accessToken, sku, quantity) =>
    requestJson(`/api/iot/spare-parts/${encodeURIComponent(sku)}/restock`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ quantity }),
    }),
  listFloorPlans: () => requestJson("/api/iot/floor-plans"),
  uploadFloorPlan: (accessToken, payload) =>
    requestJson("/api/iot/floor-plans", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getAssetLifecycle: () => requestJson("/api/iot/assets/lifecycle"),
};

export const integrationsApi = {
  // 1. Chat-channel bots
  getBotStatus: (accessToken) =>
    requestJson("/api/integrations/bots/status", {
      headers: buildHeaders(accessToken, false),
    }),
  simulateBotMessage: (accessToken, payload) =>
    requestJson("/api/integrations/bots/simulate", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),

  // 2. Calendar sync & ICS feed
  getCalendarStatus: (accessToken) =>
    requestJson("/api/integrations/calendar/status", {
      headers: buildHeaders(accessToken, false),
    }),
  rotateIcsToken: (accessToken) =>
    requestJson("/api/integrations/calendar/ics/rotate", {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  connectCalendar: (accessToken, payload) =>
    requestJson("/api/integrations/calendar/connect", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  syncCalendar: (accessToken, provider) =>
    requestJson("/api/integrations/calendar/sync", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(provider ? { provider } : {}),
    }),
  disconnectCalendar: (accessToken, provider) =>
    requestJson(`/api/integrations/calendar/connect/${encodeURIComponent(provider)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),

  // 3. ERP / LMS / SCIM connectors
  getErpConnectors: (accessToken) =>
    requestJson("/api/integrations/erp/connectors", {
      headers: buildHeaders(accessToken, false),
    }),
  createErpConnector: (accessToken, payload) =>
    requestJson("/api/integrations/erp/connectors", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runErpSync: (accessToken, connectorId, payload = {}) =>
    requestJson(`/api/integrations/erp/connectors/${encodeURIComponent(connectorId)}/sync`, {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  resolveErpConflict: (accessToken, runId, conflictId, resolution) =>
    requestJson(
      `/api/integrations/erp/runs/${encodeURIComponent(runId)}/conflicts/${encodeURIComponent(conflictId)}/resolve`,
      {
        method: "POST",
        headers: buildHeaders(accessToken, true),
        body: JSON.stringify({ resolution }),
      }
    ),

  // 4. Outbound webhooks
  listWebhooks: (accessToken) =>
    requestJson("/api/integrations/webhooks", {
      headers: buildHeaders(accessToken, false),
    }),
  createWebhook: (accessToken, payload) =>
    requestJson("/api/integrations/webhooks", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  deleteWebhook: (accessToken, webhookId) =>
    requestJson(`/api/integrations/webhooks/${encodeURIComponent(webhookId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  testFireWebhook: (accessToken, webhookId) =>
    requestJson(`/api/integrations/webhooks/${encodeURIComponent(webhookId)}/test`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),

  // 5. Public Developer API & SDK Snippets
  getDeveloperUsage: (accessToken) =>
    requestJson("/api/integrations/developer/usage", {
      headers: buildHeaders(accessToken, false),
    }),
  createApiKey: (accessToken, payload) =>
    requestJson("/api/integrations/developer/keys", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  revokeApiKey: (accessToken, keyId) =>
    requestJson(`/api/integrations/developer/keys/${encodeURIComponent(keyId)}`, {
      method: "DELETE",
      headers: buildHeaders(accessToken, false),
    }),
  getSdkSnippets: () => requestJson("/api/integrations/developer/sdk-snippets"),

  // 6. Email-to-Ticket
  getEmailLogs: (accessToken) =>
    requestJson("/api/integrations/email/logs", {
      headers: buildHeaders(accessToken, false),
    }),
  simulateInboundEmail: (accessToken, payload) =>
    requestJson("/api/integrations/email/inbound", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  syncImapMailbox: (accessToken, payload) =>
    requestJson("/api/integrations/email/imap/sync", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const mobileApi = {
  getConfig: () => requestJson("/api/mobile/config"),
  listDevices: (accessToken) =>
    requestJson("/api/mobile/push/devices", {
      headers: buildHeaders(accessToken, false),
    }),
  registerPushToken: (accessToken, payload) =>
    requestJson("/api/mobile/push/register", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updatePushTopics: (accessToken, payload) =>
    requestJson("/api/mobile/push/topics", {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  unregisterPushToken: (accessToken, pushToken) =>
    requestJson("/api/mobile/push/unregister", {
      method: "DELETE",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify({ pushToken }),
    }),
  broadcastTopicPush: (accessToken, payload) =>
    requestJson("/api/mobile/push/broadcast", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  validateGeofence: (payload) =>
    requestJson("/api/mobile/geofence/validate", {
      method: "POST",
      headers: buildHeaders("", true),
      body: JSON.stringify(payload),
    }),
  startSosLiveLocation: (accessToken, payload) =>
    requestJson("/api/mobile/sos/live-location/start", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateSosLiveLocation: (accessToken, sessionId, payload) =>
    requestJson(`/api/mobile/sos/live-location/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  stopSosLiveLocation: (accessToken, sessionId) =>
    requestJson(`/api/mobile/sos/live-location/${encodeURIComponent(sessionId)}/stop`, {
      method: "POST",
      headers: buildHeaders(accessToken, false),
    }),
  listLiveSosSessions: (accessToken) =>
    requestJson("/api/mobile/sos/live-sessions", {
      headers: buildHeaders(accessToken, false),
    }),
};

export const scaleApi = {
  getCacheStats: (accessToken) =>
    requestJson("/api/scale/cache/stats", {
      headers: buildHeaders(accessToken, false),
    }),
  invalidateCache: (accessToken, payload) =>
    requestJson("/api/scale/cache/invalidate", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  listComplaintsCursor: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") sp.set(k, String(v));
    });
    const qs = sp.toString();
    return requestJson(`/api/scale/complaints/cursor${qs ? `?${qs}` : ""}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  globalSearch: (accessToken, params = {}) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "All") sp.set(k, String(v));
    });
    return requestJson(`/api/scale/search?${sp.toString()}`, {
      headers: buildHeaders(accessToken, false),
    });
  },
  getIndexExplain: (accessToken) =>
    requestJson("/api/scale/indexes/explain", {
      headers: buildHeaders(accessToken, false),
    }),
  getStorageStatus: (accessToken) =>
    requestJson("/api/scale/storage/status", {
      headers: buildHeaders(accessToken, false),
    }),
  presignUpload: (accessToken, payload) =>
    requestJson("/api/scale/storage/presign-upload", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  uploadScannedObject: (accessToken, payload) =>
    requestJson("/api/scale/storage/upload", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  runStorageLifecycle: (accessToken, payload) =>
    requestJson("/api/scale/storage/lifecycle/run", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getTenantBranding: (tenantId = "") =>
    requestJson(
      `/api/scale/tenants/branding${tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : ""}`
    ),
  listTenants: (accessToken) =>
    requestJson("/api/scale/tenants", {
      headers: buildHeaders(accessToken, false),
    }),
  onboardTenant: (accessToken, payload) =>
    requestJson("/api/scale/tenants/onboard", {
      method: "POST",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  updateTenant: (accessToken, tenantId, payload) =>
    requestJson(`/api/scale/tenants/${encodeURIComponent(tenantId)}`, {
      method: "PATCH",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
};

export const releaseApi = {
  getWhatsNew: () => requestJson("/api/release/whats-new"),
  getFlags: (accessToken = "") =>
    requestJson("/api/release/flags", {
      headers: buildHeaders(accessToken, false),
    }),
  updateFlag: (accessToken, key, payload) =>
    requestJson(`/api/release/flags/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: buildHeaders(accessToken, true),
      body: JSON.stringify(payload),
    }),
  getObservabilityStatus: (accessToken) =>
    requestJson("/api/release/observability/status", {
      headers: buildHeaders(accessToken, false),
    }),
};
