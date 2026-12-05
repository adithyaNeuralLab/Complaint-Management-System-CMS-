import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminConsole } from "./components/AdminConsole.jsx";
import { AiPredictionPanel } from "./components/AiPredictionPanel.jsx";
import { AnalyticsPanel } from "./components/AnalyticsPanel.jsx";
import { AuthDialog } from "./components/AuthDialog.jsx";
import { CalendarView } from "./components/CalendarView.jsx";
import { CampusMapView } from "./components/CampusMapView.jsx";
import { ComplaintFormDialog } from "./components/ComplaintFormDialog.jsx";
import { ComplaintTable } from "./components/ComplaintTable.jsx";
import { ConfirmDialog } from "./components/ConfirmDialog.jsx";
import { DetailDialog } from "./components/DetailDialog.jsx";
import { FilterToolbar } from "./components/FilterToolbar.jsx";
import {
  IconAlert,
  IconGlobe,
  IconPlus,
  IconQr,
  IconShieldCheck,
  IconUser,
} from "./components/Icons.jsx";
import { KanbanBoard } from "./components/KanbanBoard.jsx";
import { KnowledgeBaseView } from "./components/KnowledgeBaseView.jsx";
import { NotificationCenter } from "./components/NotificationCenter.jsx";
import { ResolveDialog } from "./components/ResolveDialog.jsx";
import { StatsGrid } from "./components/StatsGrid.jsx";
import { ThemeControl } from "./components/ThemeControl.jsx";
import { TicketTrackerDialog } from "./components/TicketTrackerDialog.jsx";
import { ToastContainer } from "./components/ToastContainer.jsx";
import {
  API_BASE_URL,
  DEMO_AUDIT_LOGS,
  DEMO_COMPLAINTS,
  DEMO_CONFIG,
  DEMO_KB_ARTICLES,
  DEMO_NOTIFICATIONS,
  DEMO_USERS,
  exportComplaintsToCsv,
  exportComplaintsToJson,
  getAssignedPerson,
  getNextComplaintId,
  sortComplaintList,
} from "./constants/complaints.js";
import { createTranslator } from "./i18n/translations.js";

function readStoredAuth() {
  try {
    const raw = localStorage.getItem("cms_auth");
    return raw ? JSON.parse(raw) : { user: null, accessToken: "", refreshToken: "" };
  } catch {
    return { user: null, accessToken: "", refreshToken: "" };
  }
}

function readStoredLang() {
  try {
    return localStorage.getItem("cms_lang") === "kn" ? "kn" : "en";
  } catch {
    return "en";
  }
}

export default function App() {
  const [lang, setLang] = useState(readStoredLang);
  const t = useMemo(() => createTranslator(lang), [lang]);

  const [auth, setAuth] = useState(readStoredAuth);
  const [authOpen, setAuthOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);

  const [complaints, setComplaints] = useState([]);
  const [kbArticles, setKbArticles] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [config, setConfig] = useState(DEMO_CONFIG);
  const [users, setUsers] = useState(DEMO_USERS);
  const [auditLogs, setAuditLogs] = useState(DEMO_AUDIT_LOGS);
  const [serverPredictions, setServerPredictions] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [demoMode, setDemoMode] = useState(false);
  const [sseLive, setSseLive] = useState(false);

  // Navigation & Scope
  const [activeView, setActiveView] = useState("records");
  const [dashboardScope, setDashboardScope] = useState("all"); // all | mine | dept
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [sortConfig, setSortConfig] = useState({
    key: "complaint_id",
    direction: "ascending",
  });
  const [sortAnnouncement, setSortAnnouncement] = useState("");

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editingComplaint, setEditingComplaint] = useState(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [detailId, setDetailId] = useState(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("ticket");
  });
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveSubmitting, setResolveSubmitting] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState([]);
  const toastCounter = useRef(0);

  const addToast = useCallback((message, type = "success") => {
    toastCounter.current += 1;
    const id = toastCounter.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const authHeaders = useCallback(() => {
    const h = { "Content-Type": "application/json" };
    if (auth.accessToken) h.Authorization = `Bearer ${auth.accessToken}`;
    return h;
  }, [auth.accessToken]);

  const persistAuth = (nextAuth) => {
    setAuth(nextAuth);
    try {
      localStorage.setItem("cms_auth", JSON.stringify(nextAuth));
    } catch {
      // ignore
    }
  };

  const toggleLanguage = () => {
    const next = lang === "en" ? "kn" : "en";
    setLang(next);
    try {
      localStorage.setItem("cms_lang", next);
    } catch {
      // ignore
    }
  };

  const loadAllLiveData = useCallback(
    async (signal) => {
      const headers = auth.accessToken
        ? { Authorization: `Bearer ${auth.accessToken}` }
        : {};

      const [cRes, kbRes, notifRes, cfgRes, predRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/complaints`, { headers, signal }),
        fetch(`${API_BASE_URL}/api/kb`, { signal }).catch(() => null),
        auth.accessToken
          ? fetch(`${API_BASE_URL}/api/notifications`, { headers, signal }).catch(() => null)
          : Promise.resolve(null),
        fetch(`${API_BASE_URL}/api/config`, { signal }).catch(() => null),
        fetch(`${API_BASE_URL}/api/ai/predictions`, { signal }).catch(() => null),
      ]);

      if (!cRes.ok) {
        const errData = await cRes.json().catch(() => ({}));
        throw new Error(errData.message || "Failed to fetch complaints");
      }

      const complaintsData = await cRes.json();
      setComplaints(Array.isArray(complaintsData) ? complaintsData : []);

      if (kbRes?.ok) setKbArticles(await kbRes.json());
      if (notifRes?.ok) setNotifications(await notifRes.json());
      if (cfgRes?.ok) setConfig(await cfgRes.json());
      if (predRes?.ok) setServerPredictions(await predRes.json());

      if (
        auth.accessToken &&
        ["Administrator", "HOD", "Department Coordinator"].includes(auth.user?.role)
      ) {
        const [uRes, aRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/admin/users`, { headers, signal }).catch(() => null),
          ["Administrator", "HOD"].includes(auth.user?.role)
            ? fetch(`${API_BASE_URL}/api/admin/audit-logs`, { headers, signal }).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (uRes?.ok) setUsers(await uRes.json());
        if (aRes?.ok) setAuditLogs(await aRes.json());
      }
    },
    [auth.accessToken, auth.user?.role]
  );

  // Initial load
  useEffect(() => {
    const controller = new AbortController();
    async function init() {
      try {
        await loadAllLiveData(controller.signal);
        setError("");
        setDemoMode(false);
      } catch (err) {
        if (err.name === "AbortError") return;
        setError(
          `Unable to reach the backend/MongoDB at ${API_BASE_URL}. Start MongoDB & Express, or launch Demo Mode.`
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void init();
    return () => controller.abort();
  }, [loadAllLiveData]);

  // Real-time SSE updates
  useEffect(() => {
    if (demoMode || error || typeof EventSource === "undefined") {
      return undefined;
    }

    const source = new EventSource(`${API_BASE_URL}/api/events`);
    source.addEventListener("connected", () => setSseLive(true));

    const refreshQuietly = () => {
      void loadAllLiveData().catch(() => {});
    };

    source.addEventListener("complaint_created", refreshQuietly);
    source.addEventListener("complaint_updated", refreshQuietly);
    source.addEventListener("complaint_deleted", refreshQuietly);
    source.addEventListener("bulk_refresh", refreshQuietly);

    source.addEventListener("notification", (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        addToast(`${payload.subject}`, "info");
        if (
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          new Notification(payload.subject, { body: payload.message });
        }
        refreshQuietly();
      } catch {
        // ignore
      }
    });

    source.onerror = () => {
      setSseLive(false);
    };

    return () => {
      setSseLive(false);
      source.close();
    };
  }, [demoMode, error, loadAllLiveData, addToast]);

  const handleRefresh = async () => {
    if (demoMode) {
      addToast("Demo Mode is active (local preview data).", "info");
      return;
    }
    setRefreshing(true);
    try {
      await loadAllLiveData();
      setError("");
      addToast("Synced with live MongoDB backend.", "info");
    } catch (err) {
      setError(`Connection failed: ${err.message}`);
      addToast("Could not reach backend server.", "error");
    } finally {
      setRefreshing(false);
    }
  };

  const enableDemoMode = () => {
    setDemoMode(true);
    setError("");
    setLoading(false);
    setComplaints(DEMO_COMPLAINTS);
    setKbArticles(DEMO_KB_ARTICLES);
    setNotifications(DEMO_NOTIFICATIONS);
    setConfig(DEMO_CONFIG);
    setUsers(DEMO_USERS);
    setAuditLogs(DEMO_AUDIT_LOGS);
    setSelectedIds(new Set());
    if (!auth.user) {
      persistAuth({ user: DEMO_USERS[5], accessToken: "", refreshToken: "" });
    }
    addToast("Demo Mode enabled with full enterprise dataset.", "info");
  };

  const exitDemoModeAndRetry = async () => {
    setDemoMode(false);
    setLoading(true);
    try {
      await loadAllLiveData();
      setError("");
      addToast("Connected to live MongoDB backend.", "success");
    } catch {
      setError(`Still unable to reach backend at ${API_BASE_URL}.`);
    } finally {
      setLoading(false);
    }
  };

  // Auth handlers
  const handleLogin = async ({ email, password }) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Invalid credentials");
    persistAuth({
      user: data.user,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    });
    if (data.user.role === "Student" || data.user.role === "Faculty") {
      setDashboardScope("mine");
    } else if (data.user.role === "Department Coordinator") {
      setDashboardScope("dept");
    } else {
      setDashboardScope("all");
    }
    addToast(`Signed in as ${data.user.name} (${data.user.role}).`);
  };

  const handleRegister = async (payload) => {
    const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Registration failed");
    persistAuth({
      user: data.user,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    });
    setDashboardScope("mine");
    addToast(`Welcome ${data.user.name}! Account created.`);
  };

  const handleDemoSwitch = (user) => {
    persistAuth({ user, accessToken: "", refreshToken: "" });
    if (user.role === "Student" || user.role === "Faculty") {
      setDashboardScope("mine");
    } else if (user.role === "Department Coordinator") {
      setDashboardScope("dept");
    } else {
      setDashboardScope("all");
    }
    addToast(`Switched active role to ${user.role} (${user.name}).`, "info");
  };

  const handleLogout = async () => {
    if (auth.refreshToken && !demoMode) {
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ refreshToken: auth.refreshToken }),
      }).catch(() => {});
    }
    persistAuth({ user: null, accessToken: "", refreshToken: "" });
    setDashboardScope("all");
    addToast("Signed out.", "info");
  };

  // Role permissions (aligned strictly with backend RBAC)
  const currentUser = auth.user;
  const canManage = Boolean(
    currentUser &&
      ["Department Coordinator", "HOD", "Administrator"].includes(currentUser.role)
  );
  const canViewAdmin = Boolean(
    currentUser && ["HOD", "Administrator"].includes(currentUser.role)
  );

  // Scoped complaints for personalized dashboard
  const scopedComplaints = useMemo(() => {
    if (!currentUser || dashboardScope === "all") return complaints;
    if (dashboardScope === "mine") {
      return complaints.filter(
        (c) =>
          (c.reporter_user_id && c.reporter_user_id === currentUser.id) ||
          (c.student_email &&
            c.student_email.toLowerCase() === currentUser.email.toLowerCase()) ||
          c.student_name === currentUser.name
      );
    }
    if (dashboardScope === "dept") {
      return complaints.filter(
        (c) =>
          c.department === currentUser.department ||
          c.assigned_to === currentUser.name
      );
    }
    return complaints;
  }, [complaints, currentUser, dashboardScope]);

  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = scopedComplaints.filter((c) => {
      if (statusFilter !== "All" && c.status !== statusFilter) return false;
      if (priorityFilter !== "All" && c.priority !== priorityFilter) return false;
      if (categoryFilter !== "All" && c.category !== categoryFilter) return false;

      if (q) {
        const haystack = [
          c.complaint_id,
          c.tracking_token,
          c.student_name,
          c.student_id,
          c.category,
          c.department,
          c.campus_zone,
          c.location,
          c.description,
          c.assigned_to,
          c.feedback,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return sortComplaintList(filtered, sortConfig.key, sortConfig.direction);
  }, [
    scopedComplaints,
    searchQuery,
    statusFilter,
    priorityFilter,
    categoryFilter,
    sortConfig,
  ]);

  const activeDetailComplaint = useMemo(
    () => complaints.find((c) => c.complaint_id === detailId) || null,
    [complaints, detailId]
  );

  const handleSort = (key, label) => {
    const nextDirection =
      sortConfig.key === key && sortConfig.direction === "ascending"
        ? "descending"
        : "ascending";
    setSortConfig({ key, direction: nextDirection });
    setSortAnnouncement(
      `Sorted by ${label}, ${nextDirection}, ${filteredComplaints.length} rows`
    );
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setStatusFilter("All");
    setPriorityFilter("All");
    setCategoryFilter("All");
  };

  const handleToggleSelect = (complaintId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(complaintId)) next.delete(complaintId);
      else next.add(complaintId);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    const allVisibleSelected =
      filteredComplaints.length > 0 &&
      filteredComplaints.every((c) => selectedIds.has(c.complaint_id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of filteredComplaints) next.delete(item.complaint_id);
      } else {
        for (const item of filteredComplaints) next.add(item.complaint_id);
      }
      return next;
    });
  };

  // Create or Update Complaint
  const handleFormSubmit = async (payload) => {
    setFormSubmitting(true);
    try {
      if (editingComplaint) {
        if (demoMode) {
          setComplaints((prev) =>
            prev.map((item) =>
              item.complaint_id === editingComplaint.complaint_id
                ? { ...item, ...payload }
                : item
            )
          );
          addToast(`Updated ${editingComplaint.complaint_id} (Demo).`);
        } else {
          const res = await fetch(
            `${API_BASE_URL}/api/complaints/${encodeURIComponent(
              editingComplaint.complaint_id
            )}`,
            {
              method: "PUT",
              headers: authHeaders(),
              body: JSON.stringify(payload),
            }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Update failed");
          setComplaints((prev) =>
            prev.map((c) => (c.complaint_id === data.complaint_id ? data : c))
          );
          addToast(`Updated ${data.complaint_id}.`);
        }
      } else if (demoMode) {
        const newId = getNextComplaintId(complaints);
        const slaHours = config.slaHoursByPriority?.[payload.priority] || 72;
        const entry = {
          complaint_id: newId,
          tracking_token: `TRK-${Math.floor(1000 + Math.random() * 9000)}X`,
          reporter_role: currentUser?.role || "Student",
          ...payload,
          assigned_to: payload.assigned_to || getAssignedPerson(payload.category),
          status: "Pending",
          date_submitted: new Date().toISOString().split("T")[0],
          sla_hours: slaHours,
          sla_due_at: new Date(Date.now() + slaHours * 3600 * 1000).toISOString(),
          is_overdue: false,
          upvote_count: 1,
          approval: {
            required: payload.priority_score >= 80,
            status: payload.priority_score >= 80 ? "Pending HOD Approval" : "None",
          },
          history: [
            {
              action: payload.is_anonymous ? "Submitted (Anonymous)" : "Submitted",
              status: "Pending",
              note: `Assigned to ${payload.assigned_to}. SLA: ${slaHours}h.`,
              actor: payload.student_name,
              timestamp: new Date().toISOString(),
            },
          ],
          comments: [],
        };
        setComplaints((prev) => [...prev, entry]);
        setNotifications((prev) => [
          {
            _id: `n-${Date.now()}`,
            channel: "WhatsApp",
            event: "SUBMITTED",
            ticketId: newId,
            subject: `New Ticket ${newId} (${payload.priority})`,
            message: `Assigned to ${entry.assigned_to}.`,
            status: "Delivered (Demo)",
            read: false,
          },
          ...prev,
        ]);
        addToast(`Submitted ${newId} · Multi-channel alerts queued.`);
      } else {
        const res = await fetch(`${API_BASE_URL}/api/complaints`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Submit failed");
        setComplaints((prev) => [...prev, data]);
        addToast(`Submitted ${data.complaint_id} (${data.tracking_token}).`);
      }

      setFormOpen(false);
      setEditingComplaint(null);
    } catch (err) {
      addToast(err.message, "error");
    } finally {
      setFormSubmitting(false);
    }
  };

  const updateComplaintFields = async (complaintId, updates) => {
    const payload = { ...updates };
    if (payload.status === "Resolved" && !payload.resolution_date) {
      payload.resolution_date = new Date().toISOString().split("T")[0];
      payload.is_overdue = false;
    } else if (payload.status && payload.status !== "Resolved") {
      payload.resolution_date = null;
    }

    if (demoMode) {
      setComplaints((prev) =>
        prev.map((item) =>
          item.complaint_id === complaintId ? { ...item, ...payload } : item
        )
      );
      addToast(`Updated ${complaintId} (Demo).`);
      return;
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}`,
        {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Update failed");
      setComplaints((prev) =>
        prev.map((item) => (item.complaint_id === complaintId ? data : item))
      );
      addToast(payload.status ? `${complaintId} → ${payload.status}.` : `Updated ${complaintId}.`);
    } catch (err) {
      addToast(err.message, "error");
    }
  };

  const handleConfirmResolve = async (complaintId, feedback) => {
    setResolveSubmitting(true);
    try {
      await updateComplaintFields(complaintId, {
        status: "Resolved",
        feedback,
        resolution_date: new Date().toISOString().split("T")[0],
      });
      setResolveTarget(null);
    } finally {
      setResolveSubmitting(false);
    }
  };

  const handleAddComment = async (complaintId, commentPayload) => {
    if (demoMode) {
      const created = {
        _id: `demo-${Date.now()}`,
        ...commentPayload,
        created_at: new Date().toISOString(),
      };
      setComplaints((prev) =>
        prev.map((item) =>
          item.complaint_id === complaintId
            ? { ...item, comments: [...(item.comments || []), created] }
            : item
        )
      );
      addToast("Comment posted (Demo).");
      return;
    }

    const res = await fetch(
      `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}/comments`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(commentPayload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Comment failed");
    setComplaints((prev) =>
      prev.map((item) => (item.complaint_id === complaintId ? data : item))
    );
    addToast("Comment posted.");
  };

  const handleUpvote = async (complaintId) => {
    if (demoMode) {
      setComplaints((prev) =>
        prev.map((c) =>
          c.complaint_id === complaintId
            ? { ...c, upvote_count: (c.upvote_count || 1) + 1 }
            : c
        )
      );
      addToast(`Upvoted ${complaintId}.`);
      return;
    }
    const res = await fetch(
      `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}/upvote`,
      { method: "POST", headers: authHeaders() }
    );
    if (res.ok) {
      const data = await res.json();
      setComplaints((prev) =>
        prev.map((c) => (c.complaint_id === complaintId ? data : c))
      );
      addToast(`Upvoted ${complaintId}.`);
    }
  };

  const handleReopen = async (complaintId, reason) => {
    if (demoMode) {
      setComplaints((prev) =>
        prev.map((c) =>
          c.complaint_id === complaintId
            ? {
                ...c,
                status: "In Progress",
                resolution_date: null,
                reopen_count: (c.reopen_count || 0) + 1,
                history: [
                  ...(c.history || []),
                  {
                    action: "Complaint Reopened",
                    status: "In Progress",
                    note: reason,
                    actor: currentUser?.name || "Student",
                    timestamp: new Date().toISOString(),
                  },
                ],
              }
            : c
        )
      );
      addToast(`Reopened ${complaintId}.`);
      return;
    }
    const res = await fetch(
      `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}/reopen`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ reason }),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setComplaints((prev) =>
        prev.map((c) => (c.complaint_id === complaintId ? data : c))
      );
      addToast(`Reopened ${complaintId}.`);
    } else {
      addToast(data.message || "Could not reopen", "error");
    }
  };

  const handleApprovalAction = async (complaintId, payload) => {
    if (demoMode) {
      const nextStatus =
        payload.action === "request"
          ? "Pending HOD Approval"
          : payload.action === "approve"
          ? "Approved"
          : "Rejected";
      setComplaints((prev) =>
        prev.map((c) =>
          c.complaint_id === complaintId
            ? {
                ...c,
                approval: { ...(c.approval || {}), required: true, status: nextStatus, note: payload.note },
              }
            : c
        )
      );
      addToast(`Approval status: ${nextStatus} (Demo).`);
      return;
    }
    const res = await fetch(
      `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}/approval`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setComplaints((prev) =>
        prev.map((c) => (c.complaint_id === complaintId ? data : c))
      );
      addToast(`Workflow updated: ${data.approval?.status}.`);
    } else {
      addToast(data.message || "Approval action failed", "error");
    }
  };

  const handleSubmitSurvey = async (complaintId, survey) => {
    if (demoMode) {
      setComplaints((prev) =>
        prev.map((c) =>
          c.complaint_id === complaintId ? { ...c, rating: survey.overall, survey } : c
        )
      );
      addToast("Thank you for your satisfaction feedback!");
      return;
    }
    const res = await fetch(
      `${API_BASE_URL}/api/complaints/${encodeURIComponent(complaintId)}/survey`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(survey),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setComplaints((prev) =>
        prev.map((c) => (c.complaint_id === complaintId ? data : c))
      );
      addToast("Satisfaction survey submitted!");
    }
  };

  const handleBulkStatus = async (status) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (demoMode) {
      const today = new Date().toISOString().split("T")[0];
      setComplaints((prev) =>
        prev.map((item) =>
          selectedIds.has(item.complaint_id)
            ? { ...item, status, resolution_date: status === "Resolved" ? today : null }
            : item
        )
      );
      setSelectedIds(new Set());
      addToast(`Updated ${ids.length} complaint(s) to ${status} (Demo).`);
      return;
    }
    const res = await fetch(`${API_BASE_URL}/api/complaints/bulk-status`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ complaint_ids: ids, status }),
    });
    const data = await res.json();
    if (res.ok) {
      await loadAllLiveData();
      setSelectedIds(new Set());
      addToast(data.message);
    } else {
      addToast(data.message || "Bulk update failed", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmState) return;
    setDeleteBusy(true);
    try {
      if (confirmState.type === "single") {
        const targetId = confirmState.complaint.complaint_id;
        if (!demoMode) {
          const res = await fetch(
            `${API_BASE_URL}/api/complaints/${encodeURIComponent(targetId)}`,
            { method: "DELETE", headers: authHeaders() }
          );
          if (!res.ok) throw new Error("Delete failed");
        }
        setComplaints((prev) => prev.filter((c) => c.complaint_id !== targetId));
        if (detailId === targetId) setDetailId(null);
        addToast(`Deleted ${targetId}.`);
      } else {
        const ids = Array.from(selectedIds);
        if (!demoMode) {
          const res = await fetch(`${API_BASE_URL}/api/complaints/bulk-delete`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ complaint_ids: ids }),
          });
          if (!res.ok) throw new Error("Bulk delete failed");
        }
        setComplaints((prev) => prev.filter((c) => !selectedIds.has(c.complaint_id)));
        setSelectedIds(new Set());
        addToast(`Deleted ${ids.length} complaint(s).`);
      }
      setConfirmState(null);
    } catch (err) {
      addToast(err.message, "error");
    } finally {
      setDeleteBusy(false);
    }
  };

  const lookupTicketRemote = async (ticketKey) => {
    if (demoMode) return null;
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/complaints/track/${encodeURIComponent(ticketKey)}`
      );
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  // KB handlers
  const handleVoteKbHelpful = async (id) => {
    if (demoMode) {
      setKbArticles((prev) =>
        prev.map((a) => (a._id === id ? { ...a, helpfulCount: (a.helpfulCount || 0) + 1 } : a))
      );
      return;
    }
    const res = await fetch(`${API_BASE_URL}/api/kb/${id}/helpful`, { method: "POST" });
    if (res.ok) {
      const updated = await res.json();
      setKbArticles((prev) => prev.map((a) => (a._id === id ? updated : a)));
    }
  };

  const handleCreateKbArticle = async (form) => {
    if (demoMode) {
      setKbArticles((prev) => [
        {
          _id: `kb-${Date.now()}`,
          ...form,
          steps: form.steps.split("\n").filter(Boolean),
          tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean),
          helpfulCount: 1,
        },
        ...prev,
      ]);
      addToast("Published Knowledge Base article (Demo).");
      return;
    }
    const res = await fetch(`${API_BASE_URL}/api/kb`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      setKbArticles((prev) => [data, ...prev]);
      addToast("Published Knowledge Base article.");
    } else {
      addToast(data.message || "Could not publish article", "error");
    }
  };

  // Admin handlers
  const handleSaveConfig = async (nextCfg) => {
    if (demoMode) {
      setConfig((prev) => ({ ...prev, ...nextCfg }));
      addToast("Saved system configuration (Demo).");
      return;
    }
    const res = await fetch(`${API_BASE_URL}/api/admin/config`, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(nextCfg),
    });
    if (res.ok) {
      setConfig(await res.json());
      addToast("Saved system configuration.");
    } else {
      const d = await res.json().catch(() => ({}));
      addToast(d.message || "Sign in as Admin/HOD to save config", "error");
    }
  };

  const handleExportBackup = async () => {
    const payload =
      demoMode
        ? { exportedAt: new Date().toISOString(), version: "3.0.0", complaints, knowledgeBase: kbArticles, config, users }
        : await fetch(`${API_BASE_URL}/api/admin/backup`, { headers: authHeaders() }).then((r) => r.json());
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cms-full-backup-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast("Full system backup exported.");
  };

  const handleRestoreBackup = async (parsed) => {
    if (demoMode) {
      if (Array.isArray(parsed.complaints)) setComplaints(parsed.complaints);
      if (Array.isArray(parsed.knowledgeBase)) setKbArticles(parsed.knowledgeBase);
      if (parsed.config) setConfig(parsed.config);
      addToast("Restored backup into Demo Mode.");
      return;
    }
    const res = await fetch(`${API_BASE_URL}/api/admin/restore`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(parsed),
    });
    const d = await res.json();
    if (res.ok) {
      await loadAllLiveData();
      addToast(d.message);
    } else {
      addToast(d.message || "Restore failed", "error");
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-icon">
            <IconShieldCheck size={24} />
          </div>
          <div>
            <h1 className="app-title">{t("appTitle")}</h1>
            <div className="app-subtitle-row">
              <p className="app-subtitle">{t("appSubtitle")}</p>
              <span
                className={`connection-pill ${
                  demoMode
                    ? "connection-demo"
                    : error
                    ? "connection-offline"
                    : "connection-online"
                }`}
              >
                <span className="connection-dot" aria-hidden="true" />
                <span>
                  {demoMode
                    ? "Demo Mode"
                    : error
                    ? "Offline"
                    : sseLive
                    ? "Live SSE + MongoDB"
                    : "MongoDB Connected"}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon-label"
            onClick={toggleLanguage}
            title="Switch English / Kannada"
          >
            <IconGlobe size={16} />
            <span>{t("languageLabel")}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon-label"
            onClick={() => setTrackerOpen(true)}
          >
            <IconQr size={16} />
            <span>{t("trackTicket")}</span>
          </button>

          <NotificationCenter
            notifications={notifications}
            onMarkAllRead={async () => {
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
              if (!demoMode && auth.accessToken) {
                await fetch(`${API_BASE_URL}/api/notifications/read-all`, {
                  method: "POST",
                  headers: authHeaders(),
                }).catch(() => {});
              }
            }}
            onSendTestNotification={async (channel) => {
              if (demoMode) {
                setNotifications((prev) => [
                  {
                    _id: `n-${Date.now()}`,
                    channel,
                    event: "TEST",
                    ticketId: "SYSTEM",
                    subject: `Test ${channel} Alert Dispatched`,
                    message: "Simulated Email/SMS/WhatsApp delivery succeeded.",
                    status: "Delivered (Demo)",
                    read: false,
                  },
                  ...prev,
                ]);
                addToast(`Test ${channel} notification logged.`, "info");
                return;
              }
              await fetch(`${API_BASE_URL}/api/notifications/test`, {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ channel }),
              });
              await loadAllLiveData();
              addToast("Dispatched multi-channel test alert.", "info");
            }}
          />

          <ThemeControl />

          {currentUser ? (
            <div className="user-pill-group">
              <button
                type="button"
                className="btn btn-secondary btn-icon-label"
                onClick={() => setAuthOpen(true)}
                title="Switch role or view account"
              >
                <IconUser size={15} />
                <span>{currentUser.role}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
                {t("signOut")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-icon-label"
              onClick={() => setAuthOpen(true)}
            >
              <IconUser size={15} />
              <span>{t("signIn")}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingComplaint(null);
              setFormOpen(true);
            }}
          >
            <IconPlus size={18} />
            <span>{t("submitComplaint")}</span>
          </button>
        </div>
      </header>

      {error && !demoMode && (
        <div className="status-banner status-banner-error" role="alert">
          <div className="status-banner-content">
            <IconAlert size={18} />
            <span>{error}</span>
          </div>
          <div className="status-banner-actions">
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleRefresh}>
              Retry Connection
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={enableDemoMode}>
              Launch Demo Mode
            </button>
          </div>
        </div>
      )}

      {demoMode && (
        <div className="status-banner status-banner-demo" role="status">
          <div className="status-banner-content">
            <IconAlert size={18} />
            <span>
              Interactive Demo Mode active ({currentUser?.role || "Administrator"}). Switch roles via the header or reconnect to MongoDB anytime.
            </span>
          </div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={exitDemoModeAndRetry}>
            Reconnect to MongoDB
          </button>
        </div>
      )}

      {currentUser && (
        <div className="scope-bar">
          <span className="cell-sub">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.role} · {currentUser.department})
          </span>
          <div className="view-tabs" role="tablist" aria-label="Dashboard scope">
            <button
              type="button"
              role="tab"
              aria-selected={dashboardScope === "all"}
              className="view-tab-btn"
              onClick={() => setDashboardScope("all")}
            >
              {t("scopeAll")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dashboardScope === "mine"}
              className="view-tab-btn"
              onClick={() => setDashboardScope("mine")}
            >
              {t("scopeMine")}
            </button>
            {["Department Coordinator", "HOD"].includes(currentUser.role) && (
              <button
                type="button"
                role="tab"
                aria-selected={dashboardScope === "dept"}
                className="view-tab-btn"
                onClick={() => setDashboardScope("dept")}
              >
                {t("scopeDept")}
              </button>
            )}
          </div>
        </div>
      )}

      <StatsGrid
        complaints={scopedComplaints}
        activeStatus={statusFilter}
        t={t}
        onSelectStatus={(nextStatus) => {
          setStatusFilter(nextStatus);
          if (!["records", "board"].includes(activeView)) setActiveView("records");
        }}
      />

      <main className="workspace-panel">
        <div className="workspace-top">
          <h2 className="workspace-heading">
            {t(`tabs.${activeView}`, activeView)}
          </h2>

          <div role="tablist" aria-label="Workspace views" className="view-tabs view-tabs-wrap">
            {[
              ["records", t("tabs.records")],
              ["board", t("tabs.board")],
              ["calendar", t("tabs.calendar")],
              ["map", t("tabs.map")],
              ["analytics", t("tabs.analytics")],
              ["kb", t("tabs.kb")],
              ["ai", t("tabs.ai")],
              ...(canViewAdmin ? [["admin", t("tabs.admin")]] : []),
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeView === key}
                className="view-tab-btn"
                onClick={() => setActiveView(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {["records", "board"].includes(activeView) && (
          <FilterToolbar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            statusFilter={statusFilter}
            onStatusChange={setStatusFilter}
            priorityFilter={priorityFilter}
            onPriorityChange={setPriorityFilter}
            categoryFilter={categoryFilter}
            onCategoryChange={setCategoryFilter}
            onClearFilters={handleClearFilters}
            onRefresh={handleRefresh}
            onExportCsv={() => {
              exportComplaintsToCsv(filteredComplaints);
              addToast(`Exported ${filteredComplaints.length} record(s) to CSV.`, "info");
            }}
            onExportJson={() => {
              exportComplaintsToJson(filteredComplaints);
              addToast(`Exported ${filteredComplaints.length} record(s) to JSON.`, "info");
            }}
            totalCount={scopedComplaints.length}
            filteredCount={filteredComplaints.length}
            selectedCount={canManage ? selectedIds.size : 0}
            onBulkStatus={handleBulkStatus}
            onBulkDelete={() =>
              setConfirmState({
                type: "bulk",
                title: `Delete ${selectedIds.size} complaint(s)?`,
                message: `This will permanently remove ${selectedIds.size} selected complaint record(s).`,
              })
            }
            onClearSelection={() => setSelectedIds(new Set())}
            refreshing={refreshing}
          />
        )}

        {activeView === "records" && (
          <ComplaintTable
            complaints={filteredComplaints}
            loading={loading}
            sortConfig={sortConfig}
            sortAnnouncement={sortAnnouncement}
            onSort={handleSort}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onToggleSelectAll={handleToggleSelectAll}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
            onEdit={(c) => {
              setEditingComplaint(c);
              setFormOpen(true);
            }}
            onStartProgress={(c) =>
              updateComplaintFields(c.complaint_id, { status: "In Progress" })
            }
            onEscalate={(c) =>
              updateComplaintFields(c.complaint_id, { status: "Escalated" })
            }
            onOpenResolve={(c) => setResolveTarget(c)}
            onRequestDelete={(c) =>
              setConfirmState({
                type: "single",
                complaint: c,
                title: `Delete ${c.complaint_id}?`,
                message: `Permanently delete ${c.student_name}'s ${c.category} complaint?`,
              })
            }
            onUpvote={handleUpvote}
            canManage={canManage}
          />
        )}

        {activeView === "board" && (
          <KanbanBoard
            complaints={filteredComplaints}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
            onStartProgress={(c) =>
              updateComplaintFields(c.complaint_id, { status: "In Progress" })
            }
            onEscalate={(c) =>
              updateComplaintFields(c.complaint_id, { status: "Escalated" })
            }
            onOpenResolve={(c) => setResolveTarget(c)}
          />
        )}

        {activeView === "calendar" && (
          <CalendarView
            complaints={scopedComplaints}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
          />
        )}

        {activeView === "map" && (
          <CampusMapView
            complaints={scopedComplaints}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
          />
        )}

        {activeView === "analytics" && (
          <AnalyticsPanel complaints={scopedComplaints} onToast={addToast} />
        )}

        {activeView === "kb" && (
          <KnowledgeBaseView
            articles={kbArticles}
            lang={lang}
            canEdit={canManage}
            onVoteHelpful={handleVoteKbHelpful}
            onCreateArticle={handleCreateKbArticle}
          />
        )}

        {activeView === "ai" && (
          <AiPredictionPanel
            complaints={complaints}
            serverPredictions={serverPredictions}
            onFilterCategory={(cat) => {
              setCategoryFilter(cat);
              setActiveView("records");
            }}
          />
        )}

        {activeView === "admin" && canViewAdmin && (
          <AdminConsole
            key={config?._id || config?.erpIntegration?.lastSyncAt || "admin-cfg"}
            config={config}
            users={users}
            auditLogs={auditLogs}
            complaints={complaints}
            currentUser={currentUser}
            onSaveConfig={handleSaveConfig}
            onToggleUserAvailability={async (id, isAvailable) => {
              if (demoMode) {
                setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, isAvailable } : u)));
                addToast("Updated staff availability (Demo).");
                return;
              }
              const res = await fetch(`${API_BASE_URL}/api/admin/users/${id}`, {
                method: "PATCH",
                headers: authHeaders(),
                body: JSON.stringify({ isAvailable }),
              });
              if (res.ok) {
                const updated = await res.json();
                setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
                addToast("Updated staff availability.");
              }
            }}
            onChangeUserRole={async (id, role) => {
              if (demoMode) {
                setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, role } : u)));
                addToast(`Updated role to ${role} (Demo).`);
                return;
              }
              const res = await fetch(`${API_BASE_URL}/api/admin/users/${id}`, {
                method: "PATCH",
                headers: authHeaders(),
                body: JSON.stringify({ role }),
              });
              if (res.ok) {
                const updated = await res.json();
                setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
                addToast(`Updated role to ${role}.`);
              }
            }}
            onRunScheduledReport={async () => {
              if (demoMode) {
                addToast("Dispatched weekly PDF summary to admin@campus.edu (Demo).", "info");
                return;
              }
              const res = await fetch(`${API_BASE_URL}/api/admin/reports/run`, {
                method: "POST",
                headers: authHeaders(),
              });
              const d = await res.json();
              addToast(d.message || "Scheduled report triggered.", "info");
            }}
            onArchiveOld={async (days) => {
              if (demoMode) {
                addToast(`Archived resolved tickets older than ${days} days (Demo).`);
                return;
              }
              const res = await fetch(`${API_BASE_URL}/api/admin/archive`, {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ retentionDays: days }),
              });
              const d = await res.json();
              await loadAllLiveData();
              addToast(d.message);
            }}
            onExportBackup={handleExportBackup}
            onRestoreBackup={handleRestoreBackup}
            onSyncErp={async () => {
              if (demoMode) {
                addToast("Synced 1,420 student/faculty records with CampusSIS ERP (Demo).");
                return;
              }
              const res = await fetch(`${API_BASE_URL}/api/admin/erp-sync`, {
                method: "POST",
                headers: authHeaders(),
              });
              const d = await res.json();
              addToast(d.message);
            }}
          />
        )}
      </main>

      <AuthDialog
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
        onDemoSwitch={handleDemoSwitch}
        demoMode={demoMode}
      />

      <TicketTrackerDialog
        open={trackerOpen}
        complaints={complaints}
        onLookupApi={lookupTicketRemote}
        onClose={() => setTrackerOpen(false)}
        onOpenFullDetail={(c) => setDetailId(c.complaint_id)}
      />

      <ComplaintFormDialog
        key={editingComplaint?.complaint_id || (formOpen ? "new-form" : "closed")}
        open={formOpen}
        initialComplaint={editingComplaint}
        currentUser={currentUser}
        complaints={complaints}
        kbArticles={kbArticles}
        demoMode={demoMode}
        submitting={formSubmitting}
        onClose={() => {
          setFormOpen(false);
          setEditingComplaint(null);
        }}
        onSubmit={handleFormSubmit}
        onUpvoteDuplicate={(dupId) => {
          void handleUpvote(dupId);
          setFormOpen(false);
        }}
        onSelfSolved={(art) => {
          void handleVoteKbHelpful(art._id);
          setFormOpen(false);
          addToast("Glad the self-service guide solved your issue!", "success");
        }}
      />

      <ResolveDialog
        key={resolveTarget?.complaint_id || "resolve-closed"}
        open={Boolean(resolveTarget)}
        complaint={resolveTarget}
        submitting={resolveSubmitting}
        onClose={() => setResolveTarget(null)}
        onConfirm={handleConfirmResolve}
      />

      <DetailDialog
        key={activeDetailComplaint?.complaint_id || "detail-closed"}
        open={Boolean(activeDetailComplaint)}
        complaint={activeDetailComplaint}
        currentUser={currentUser}
        demoMode={demoMode}
        onClose={() => setDetailId(null)}
        onUpdateFields={updateComplaintFields}
        onOpenResolve={(c) => setResolveTarget(c)}
        onAddComment={handleAddComment}
        onSubmitSurvey={handleSubmitSurvey}
        onReopen={handleReopen}
        onUpvote={handleUpvote}
        onApprovalAction={handleApprovalAction}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || "Confirm Deletion"}
        message={confirmState?.message || ""}
        busy={deleteBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={handleConfirmDelete}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
