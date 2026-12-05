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
    throw new Error(data.message || `Request failed (${response.status})`);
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
    ["Administrator", "HOD", "Department Coordinator"].includes(role)
  ) {
    const [uRes, aRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/admin/users`, { headers, signal }).catch(() => null),
      ["Administrator", "HOD"].includes(role)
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
};
