import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { AppHeader } from "./components/AppHeader.jsx";
import { AuthDialog } from "./components/AuthDialog.jsx";
import { CalendarView } from "./components/CalendarView.jsx";
import { ChatbotWidget } from "./components/ChatbotWidget.jsx";
import { CommandPalette } from "./components/CommandPalette.jsx";
import { ComplaintFormDialog } from "./components/ComplaintFormDialog.jsx";
import { ComplaintTable } from "./components/ComplaintTable.jsx";
import { ConfirmDialog } from "./components/ConfirmDialog.jsx";
import { DetailDialog } from "./components/DetailDialog.jsx";
import { EmergencySosDialog } from "./components/EmergencySosDialog.jsx";
import { FilterToolbar } from "./components/FilterToolbar.jsx";
import { IconAlert } from "./components/Icons.jsx";
import { KanbanBoard } from "./components/KanbanBoard.jsx";
import { KeyboardShortcutsModal } from "./components/KeyboardShortcutsModal.jsx";
import { KnowledgeBaseView } from "./components/KnowledgeBaseView.jsx";
import { OnboardingTourModal } from "./components/OnboardingTourModal.jsx";
import { ResolveDialog } from "./components/ResolveDialog.jsx";
import { StatsGrid } from "./components/StatsGrid.jsx";
import { TicketTrackerDialog } from "./components/TicketTrackerDialog.jsx";
import { ToastContainer } from "./components/ToastContainer.jsx";
import { WhatsNewModal } from "./components/WhatsNewModal.jsx";
import { parseIncomingDeepLink } from "./services/nativeBridge.js";
import { initFrontendSentry } from "./services/sentryClient.js";

// Route/tab-based code splitting for secondary heavy workspaces (v4.15.0)
const AdminConsole = lazy(() =>
  import("./components/AdminConsole.jsx").then((m) => ({ default: m.AdminConsole }))
);
const AiPredictionPanel = lazy(() =>
  import("./components/AiPredictionPanel.jsx").then((m) => ({ default: m.AiPredictionPanel }))
);
const AnalyticsSuiteView = lazy(() =>
  import("./components/AnalyticsSuiteView.jsx").then((m) => ({ default: m.AnalyticsSuiteView }))
);
const CampusMapView = lazy(() =>
  import("./components/CampusMapView.jsx").then((m) => ({ default: m.CampusMapView }))
);
const CampusServicesHubView = lazy(() =>
  import("./components/CampusServicesHubView.jsx").then((m) => ({
    default: m.CampusServicesHubView,
  }))
);
const FeedbackImpactView = lazy(() =>
  import("./components/FeedbackImpactView.jsx").then((m) => ({ default: m.FeedbackImpactView }))
);
const GovernanceHubView = lazy(() =>
  import("./components/GovernanceHubView.jsx").then((m) => ({ default: m.GovernanceHubView }))
);
const IntegrationsHubView = lazy(() =>
  import("./components/IntegrationsHubView.jsx").then((m) => ({ default: m.IntegrationsHubView }))
);
const IotFacilityHubView = lazy(() =>
  import("./components/IotFacilityHubView.jsx").then((m) => ({ default: m.IotFacilityHubView }))
);
const MobilePwaHubView = lazy(() =>
  import("./components/MobilePwaHubView.jsx").then((m) => ({ default: m.MobilePwaHubView }))
);
const NotificationCenterView = lazy(() =>
  import("./components/NotificationCenterView.jsx").then((m) => ({
    default: m.NotificationCenterView,
  }))
);
const ScaleMultiTenantHubView = lazy(() =>
  import("./components/ScaleMultiTenantHubView.jsx").then((m) => ({
    default: m.ScaleMultiTenantHubView,
  }))
);
const SecurityPrivacyHubView = lazy(() =>
  import("./components/SecurityPrivacyHubView.jsx").then((m) => ({
    default: m.SecurityPrivacyHubView,
  }))
);
const TriageHubView = lazy(() =>
  import("./components/TriageHubView.jsx").then((m) => ({ default: m.TriageHubView }))
);
import {
  API_BASE_URL,
  DEMO_APPOINTMENTS,
  DEMO_ASSETS,
  DEMO_AUDIT_LOGS,
  DEMO_BUDGETS,
  DEMO_COMPLAINTS,
  DEMO_CONFIG,
  DEMO_KB_ARTICLES,
  DEMO_NOTIFICATIONS,
  DEMO_POLLS,
  DEMO_USERS,
  exportComplaintsToCsv,
  exportComplaintsToJson,
  getAssignedPerson,
  getNextComplaintId,
  sortComplaintList,
} from "./constants/complaints.js";
import { useToasts } from "./hooks/useToasts.js";
import {
  SUPPORTED_LANGUAGES,
  createTranslator,
  isRtlLanguage,
} from "./i18n/translations.js";
import {
  adminApi,
  authApi,
  complaintsApi,
  fetchDashboardBundle,
  governanceApi,
  kbApi,
  notificationsApi,
  releaseApi,
} from "./services/apiClient.js";
import {
  enqueueOfflineDraft,
  loadOfflineDrafts,
  removeOfflineDraft,
} from "./services/offlineQueue.js";

function readStoredAuth() {
  try {
    const raw = localStorage.getItem("cms_auth");
    return raw ? JSON.parse(raw) : { user: null, accessToken: "", refreshToken: "" };
  } catch {
    return { user: null, accessToken: "", refreshToken: "" };
  }
}

const VALID_LANG_CODES = SUPPORTED_LANGUAGES.map((entry) => entry.code);

function readStoredLang() {
  try {
    const val = localStorage.getItem("cms_lang");
    return VALID_LANG_CODES.includes(val) ? val : "en";
  } catch {
    return "en";
  }
}

export default function App() {
  const [lang, setLang] = useState(readStoredLang);
  const t = useMemo(() => createTranslator(lang), [lang]);
  const { toasts, addToast, dismissToast } = useToasts();

  const [auth, setAuth] = useState(readStoredAuth);
  const [authOpen, setAuthOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [whatsNewData, setWhatsNewData] = useState(null);
  const [featureFlags, setFeatureFlags] = useState([]);

  const [complaints, setComplaints] = useState([]);
  const [kbArticles, setKbArticles] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [appointments, setAppointments] = useState(DEMO_APPOINTMENTS);
  const [assets, setAssets] = useState(DEMO_ASSETS);
  const [budgets, setBudgets] = useState(DEMO_BUDGETS);
  const [polls, setPolls] = useState(DEMO_POLLS);
  const [offlineDrafts, setOfflineDrafts] = useState(loadOfflineDrafts);
  const [config, setConfig] = useState(DEMO_CONFIG);
  const [users, setUsers] = useState(DEMO_USERS);
  const [auditLogs, setAuditLogs] = useState(DEMO_AUDIT_LOGS);
  const [serverPredictions, setServerPredictions] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [demoMode, setDemoMode] = useState(false);
  const [sseLive, setSseLive] = useState(false);

  // Navigation & Filters
  const [activeView, setActiveView] = useState("records");
  const [dashboardScope, setDashboardScope] = useState("all");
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
  const [formOpen, setFormOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    return Boolean(new URLSearchParams(window.location.search).get("location"));
  });
  const [editingComplaint, setEditingComplaint] = useState(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const qrLoc = params.get("location");
    if (!qrLoc) return null;
    return {
      location: qrLoc,
      category: params.get("category") || "Classroom",
      campus_zone: params.get("zone") || "Academic Block A",
    };
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [detailId, setDetailId] = useState(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("ticket");
  });
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveSubmitting, setResolveSubmitting] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const persistAuth = (nextAuth) => {
    setAuth(nextAuth);
    try {
      localStorage.setItem("cms_auth", JSON.stringify(nextAuth));
    } catch {
      // ignore
    }
  };

  const applyUserScope = (user) => {
    if (user.role === "Student" || user.role === "Faculty") setDashboardScope("mine");
    else if (user.role === "Department Coordinator") setDashboardScope("dept");
    else setDashboardScope("all");
  };

  const changeLanguage = (next) => {
    const clean = VALID_LANG_CODES.includes(next) ? next : "en";
    setLang(clean);
    try {
      localStorage.setItem("cms_lang", clean);
    } catch {
      // ignore
    }
  };

  // Sync HTML dir/lang attributes for 9-language i18n including RTL Urdu (v5.0.0)
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtlLanguage(lang) ? "rtl" : "ltr";
  }, [lang]);

  // Initialize Sentry frontend error reporting & fetch What's New / Feature Flags
  useEffect(() => {
    initFrontendSentry();
    let cancelled = false;
    (async () => {
      const [wn, fl] = await Promise.all([
        releaseApi.getWhatsNew().catch(() => null),
        releaseApi.getFlags(auth.accessToken).catch(() => null),
      ]);
      if (cancelled) return;
      if (wn) setWhatsNewData(wn);
      if (fl?.flags) setFeatureFlags(fl.flags);
    })();
    return () => {
      cancelled = true;
    };
  }, [auth.accessToken]);

  // Global UX keyboard shortcuts: Ctrl+K, ?, N, T, W, G, Esc (v5.0.0)
  useEffect(() => {
    const onKeyDown = (ev) => {
      const key = ev.key;
      if ((ev.ctrlKey || ev.metaKey) && key.toLowerCase() === "k") {
        ev.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      if (key === "Escape") {
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        setWhatsNewOpen(false);
        setTourOpen(false);
        return;
      }
      const tag = (ev.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || ev.target?.isContentEditable) {
        return;
      }
      if (key === "?") {
        ev.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (key.toLowerCase() === "n") {
        ev.preventDefault();
        setEditingComplaint(null);
        setFormOpen(true);
      } else if (key.toLowerCase() === "t") {
        ev.preventDefault();
        setTrackerOpen(true);
      } else if (key.toLowerCase() === "w") {
        ev.preventDefault();
        setWhatsNewOpen(true);
      } else if (key.toLowerCase() === "g") {
        ev.preventDefault();
        setTourOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadAllLiveData = useCallback(
    async (signal) => {
      const bundle = await fetchDashboardBundle({
        accessToken: auth.accessToken,
        role: auth.user?.role,
        signal,
      });
      setComplaints(bundle.complaints);
      if (bundle.kbArticles) setKbArticles(bundle.kbArticles);
      if (bundle.notifications) setNotifications(bundle.notifications);
      if (bundle.config) setConfig(bundle.config);
      if (bundle.predictions) setServerPredictions(bundle.predictions);
      if (bundle.users) setUsers(bundle.users);
      if (bundle.auditLogs) setAuditLogs(bundle.auditLogs);

      const [apts, asts, buds, pls] = await Promise.all([
        governanceApi.getAppointments().catch(() => null),
        governanceApi.getAssets().catch(() => null),
        governanceApi.getBudgets().catch(() => null),
        governanceApi.getPolls().catch(() => null),
      ]);
      if (Array.isArray(apts)) setAppointments(apts);
      if (Array.isArray(asts)) setAssets(asts);
      if (Array.isArray(buds)) setBudgets(buds);
      if (Array.isArray(pls)) setPolls(pls);
    },
    [auth.accessToken, auth.user?.role]
  );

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

  // Handle incoming Deep Links (/ticket/C001), Quick Actions (?action=sos|new-complaint) & Share-Sheet (?action=share)
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const applyDeepLink = (rawUrl) => {
      const parsed = parseIncomingDeepLink(rawUrl);
      if (!parsed) return;
      if (parsed.type === "open_ticket") {
        setDetailId(parsed.ticketId);
      } else if (parsed.type === "quick_action_sos") {
        setSosOpen(true);
      } else if (parsed.type === "quick_action_new_complaint") {
        setEditingComplaint(null);
        setFormOpen(true);
      } else if (parsed.type === "share_target" || parsed.type === "facility_qr") {
        setEditingComplaint({
          location: parsed.location || "",
          category: parsed.category || "Other",
          campus_zone: parsed.campus_zone || "",
          description: parsed.description || "",
        });
        setFormOpen(true);
      }
    };

    const timer = setTimeout(() => applyDeepLink(window.location.href), 0);
    const capApp = window.Capacitor?.Plugins?.App;
    let listenerHandle = null;
    if (capApp?.addListener) {
      Promise.resolve(
        capApp.addListener("appUrlOpen", (event) => {
          if (event?.url) applyDeepLink(event.url);
        })
      )
        .then((handle) => {
          listenerHandle = handle;
        })
        .catch(() => {});
    }
    return () => {
      clearTimeout(timer);
      if (listenerHandle?.remove) void listenerHandle.remove();
    };
  }, []);

  useEffect(() => {
    if (demoMode || error || typeof EventSource === "undefined") return undefined;

    const source = new EventSource(`${API_BASE_URL}/api/events`);
    source.addEventListener("connected", () => setSseLive(true));
    const refreshQuietly = () => void loadAllLiveData().catch(() => {});

    source.addEventListener("complaint_created", refreshQuietly);
    source.addEventListener("complaint_updated", refreshQuietly);
    source.addEventListener("complaint_deleted", refreshQuietly);
    source.addEventListener("bulk_refresh", refreshQuietly);
    source.addEventListener("sos_alert", (ev) => {
      try {
        const sos = JSON.parse(ev.data);
        addToast(`SOS ALERT ${sos.complaint_id}: ${sos.sos_type} @ ${sos.location}`, "error");
        refreshQuietly();
      } catch {
        // ignore
      }
    });
    source.addEventListener("notification", (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        addToast(`${payload.subject}`, "info");
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(payload.subject, { body: payload.message });
        }
        refreshQuietly();
      } catch {
        // ignore
      }
    });
    source.onerror = () => setSseLive(false);

    return () => {
      setSseLive(false);
      source.close();
    };
  }, [demoMode, error, loadAllLiveData, addToast]);

  const handleRefresh = async () => {
    if (demoMode) return addToast("Demo Mode is active (local preview data).", "info");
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
    setAppointments(DEMO_APPOINTMENTS);
    setAssets(DEMO_ASSETS);
    setBudgets(DEMO_BUDGETS);
    setPolls(DEMO_POLLS);
    setSelectedIds(new Set());
    if (!auth.user) persistAuth({ user: DEMO_USERS[5], accessToken: "", refreshToken: "" });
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

  const handleLogin = async (creds) => {
    const data = await authApi.login(creds);
    if (data.requires2fa) return data;
    persistAuth({ user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken });
    applyUserScope(data.user);
    if (data.suspiciousLoginAlert) {
      addToast("Security notice: login detected from a new device after failed attempts.", "error");
    } else {
      addToast(`Signed in as ${data.user.name} (${data.user.role}).`);
    }
    return data;
  };

  const handleSsoLogin = async (provider, email, name) => {
    if (demoMode) {
      const ssoUser = { ...DEMO_USERS[0], email, name: name || "Institutional SSO User", ssoProvider: provider };
      persistAuth({ user: ssoUser, accessToken: "", refreshToken: "" });
      applyUserScope(ssoUser);
      return addToast(`Signed in via ${provider.toUpperCase()} SSO (Demo).`);
    }
    const data = await authApi.ssoLogin(provider, email, name);
    persistAuth({ user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken });
    applyUserScope(data.user);
    addToast(`Authenticated via ${provider.toUpperCase()} Institutional SSO.`);
  };

  const syncOfflineDrafts = async () => {
    const queue = loadOfflineDrafts();
    if (queue.length === 0) return;
    if (demoMode) {
      for (const item of queue) {
        const nextId = getNextComplaintId(complaints);
        setComplaints((prev) => [{ ...item.payload, complaint_id: nextId, status: "Pending", date_submitted: new Date().toISOString().split("T")[0] }, ...prev]);
        removeOfflineDraft(item.draftId);
      }
      setOfflineDrafts(loadOfflineDrafts());
      return addToast(`Synced ${queue.length} offline draft(s) into Demo workspace.`);
    }
    let synced = 0;
    for (const item of queue) {
      try {
        await complaintsApi.create(auth.accessToken, item.payload);
        removeOfflineDraft(item.draftId);
        synced += 1;
      } catch {
        break;
      }
    }
    setOfflineDrafts(loadOfflineDrafts());
    if (synced > 0) {
      await loadAllLiveData().catch(() => {});
      addToast(`Synced ${synced} queued offline complaint(s) to server.`);
    }
  };

  const handleVoiceCommand = (spoken) => {
    if (spoken === "unsupported") {
      return addToast("Voice recognition is not supported in this browser.", "info");
    }
    const cmd = String(spoken).toLowerCase();
    if (cmd.includes("sos") || cmd.includes("emergency")) return setSosOpen(true);
    if (cmd.includes("submit") || cmd.includes("new")) { setEditingComplaint(null); return setFormOpen(true); }
    if (cmd.includes("map")) return setActiveView("map");
    if (cmd.includes("analytics") || cmd.includes("report")) return setActiveView("analytics");
    if (cmd.includes("governance") || cmd.includes("poll") || cmd.includes("asset")) return setActiveView("governance");
    if (cmd.includes("knowledge") || cmd.includes("faq")) return setActiveView("kb");
    if (cmd.includes("calendar")) return setActiveView("calendar");
    if (cmd.includes("board")) return setActiveView("board");
    if (cmd.includes("admin") && canViewAdmin) return setActiveView("admin");
    addToast(`Voice heard: "${spoken}" (Try 'open map', 'open governance', 'submit complaint', 'open SOS').`, "info");
  };

  const handleRegister = async (payload) => {
    const data = await authApi.register(payload);
    persistAuth({ user: data.user, accessToken: data.accessToken, refreshToken: data.refreshToken });
    setDashboardScope("mine");
    addToast(`Welcome ${data.user.name}! Account created.`);
  };

  const handleDemoSwitch = (user) => {
    persistAuth({ user, accessToken: "", refreshToken: "" });
    applyUserScope(user);
    addToast(`Switched active role to ${user.role} (${user.name}).`, "info");
  };

  const handleLogout = async () => {
    if (auth.refreshToken && !demoMode) {
      await authApi.logout(auth.accessToken, auth.refreshToken);
    }
    persistAuth({ user: null, accessToken: "", refreshToken: "" });
    setDashboardScope("all");
    addToast("Signed out.", "info");
  };

  const currentUser = auth.user;
  const canManage = Boolean(
    currentUser && ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(currentUser.role)
  );
  const canViewAdmin = Boolean(
    currentUser && ["HOD", "Administrator", "Super Administrator"].includes(currentUser.role)
  );

  const scopedComplaints = useMemo(() => {
    if (!currentUser || dashboardScope === "all") return complaints;
    if (dashboardScope === "mine") {
      return complaints.filter(
        (c) =>
          (c.reporter_user_id && c.reporter_user_id === currentUser.id) ||
          (c.student_email && c.student_email.toLowerCase() === currentUser.email.toLowerCase()) ||
          c.student_name === currentUser.name
      );
    }
    if (dashboardScope === "dept") {
      return complaints.filter(
        (c) => c.department === currentUser.department || c.assigned_to === currentUser.name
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
          c.complaint_id, c.tracking_token, c.student_name, c.student_id,
          c.category, c.department, c.campus_zone, c.location,
          c.description, c.assigned_to, c.feedback,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return sortComplaintList(filtered, sortConfig.key, sortConfig.direction);
  }, [scopedComplaints, searchQuery, statusFilter, priorityFilter, categoryFilter, sortConfig]);

  const activeDetailComplaint = useMemo(
    () => complaints.find((c) => c.complaint_id === detailId) || null,
    [complaints, detailId]
  );

  const handleSort = (key, label) => {
    const nextDirection =
      sortConfig.key === key && sortConfig.direction === "ascending" ? "descending" : "ascending";
    setSortConfig({ key, direction: nextDirection });
    setSortAnnouncement(`Sorted by ${label}, ${nextDirection}, ${filteredComplaints.length} rows`);
  };

  const handleFormSubmit = async (payload) => {
    setFormSubmitting(true);
    try {
      if (editingComplaint) {
        if (demoMode) {
          setComplaints((prev) =>
            prev.map((item) =>
              item.complaint_id === editingComplaint.complaint_id ? { ...item, ...payload } : item
            )
          );
          addToast(`Updated ${editingComplaint.complaint_id} (Demo).`);
        } else {
          const data = await complaintsApi.update(auth.accessToken, editingComplaint.complaint_id, payload);
          setComplaints((prev) => prev.map((c) => (c.complaint_id === data.complaint_id ? data : c)));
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
          history: [{
            action: payload.is_anonymous ? "Submitted (Anonymous)" : "Submitted",
            status: "Pending",
            note: `Assigned to ${payload.assigned_to}. SLA: ${slaHours}h.`,
            actor: payload.student_name,
            timestamp: new Date().toISOString(),
          }],
          comments: [],
        };
        setComplaints((prev) => [...prev, entry]);
        addToast(`Submitted ${newId} · Multi-channel alerts queued.`);
      } else {
        const data = await complaintsApi.create(auth.accessToken, payload);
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
          item.complaint_id === complaintId
            ? { ...item, ...payload, version: (item.version || 1) + 1 }
            : item
        )
      );
      addToast(`Updated ${complaintId} (Demo).`);
      return { ok: true };
    }
    try {
      const data = await complaintsApi.update(auth.accessToken, complaintId, payload);
      setComplaints((prev) => prev.map((item) => (item.complaint_id === complaintId ? data : item)));
      addToast(payload.status ? `${complaintId} → ${payload.status}.` : `Updated ${complaintId}.`);
      return { ok: true, data };
    } catch (err) {
      addToast(err.message, "error");
      return {
        ok: false,
        conflict: err.status === 409,
        serverState: err.serverState || null,
        error: err,
      };
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmState) return;
    setDeleteBusy(true);
    try {
      if (confirmState.type === "single") {
        const targetId = confirmState.complaint.complaint_id;
        if (!demoMode) await complaintsApi.remove(auth.accessToken, targetId);
        setComplaints((prev) => prev.filter((c) => c.complaint_id !== targetId));
        if (detailId === targetId) setDetailId(null);
        addToast(`Deleted ${targetId}.`);
      } else {
        const ids = Array.from(selectedIds);
        if (!demoMode) await complaintsApi.bulkDelete(auth.accessToken, ids);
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

  return (
    <div className="app-shell">
      <AppHeader
        t={t}
        lang={lang}
        demoMode={demoMode}
        error={error}
        sseLive={sseLive}
        offlineCount={offlineDrafts.length}
        notifications={notifications}
        currentUser={currentUser}
        onChangeLanguage={changeLanguage}
        onOpenTracker={() => setTrackerOpen(true)}
        onOpenSos={() => setSosOpen(true)}
        onSyncOffline={syncOfflineDrafts}
        onVoiceCommand={handleVoiceCommand}
        onMarkAllRead={async () => {
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          if (!demoMode && auth.accessToken) await notificationsApi.markAllRead(auth.accessToken);
        }}
        onSendTestNotification={async (channel) => {
          if (demoMode) {
            setNotifications((prev) => [{
              _id: `n-${Date.now()}`, channel, event: "TEST", ticketId: "SYSTEM",
              subject: `Test ${channel} Alert Dispatched`,
              message: "Simulated Email/SMS/WhatsApp delivery succeeded.",
              status: "Delivered (Demo)", read: false,
            }, ...prev]);
            return addToast(`Test ${channel} notification logged.`, "info");
          }
          try {
            await notificationsApi.sendTest(auth.accessToken, channel);
            await loadAllLiveData();
            addToast("Dispatched multi-channel test alert.", "info");
          } catch (err) {
            addToast(err.message, "error");
          }
        }}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
        onOpenNewComplaint={() => { setEditingComplaint(null); setFormOpen(true); }}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenWhatsNew={() => setWhatsNewOpen(true)}
        onOpenTour={() => setTourOpen(true)}
      />

      {error && !demoMode && (
        <div className="status-banner status-banner-error" role="alert">
          <div className="status-banner-content"><IconAlert size={18} /><span>{error}</span></div>
          <div className="status-banner-actions">
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleRefresh}>Retry Connection</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={enableDemoMode}>Launch Demo Mode</button>
          </div>
        </div>
      )}

      {demoMode && (
        <div className="status-banner status-banner-demo" role="status">
          <div className="status-banner-content">
            <IconAlert size={18} />
            <span>Interactive Demo Mode active ({currentUser?.role || "Administrator"}). Switch roles via the header or reconnect to MongoDB anytime.</span>
          </div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={exitDemoModeAndRetry}>Reconnect to MongoDB</button>
        </div>
      )}

      {currentUser && (
        <div className="scope-bar">
          <span className="cell-sub">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.role} · {currentUser.department})
          </span>
          <div className="view-tabs" role="tablist" aria-label="Dashboard scope">
            <button type="button" role="tab" aria-selected={dashboardScope === "all"} className="view-tab-btn" onClick={() => setDashboardScope("all")}>{t("scopeAll")}</button>
            <button type="button" role="tab" aria-selected={dashboardScope === "mine"} className="view-tab-btn" onClick={() => setDashboardScope("mine")}>{t("scopeMine")}</button>
            {["Department Coordinator", "HOD"].includes(currentUser.role) && (
              <button type="button" role="tab" aria-selected={dashboardScope === "dept"} className="view-tab-btn" onClick={() => setDashboardScope("dept")}>{t("scopeDept")}</button>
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
          <h2 className="workspace-heading">{t(`tabs.${activeView}`, activeView)}</h2>
          <div role="tablist" aria-label="Workspace views" className="view-tabs view-tabs-wrap">
            {[
              ["records", t("tabs.records")],
              ["board", t("tabs.board")],
              ["calendar", t("tabs.calendar")],
              ["map", t("tabs.map")],
              ["analytics", t("tabs.analytics")],
              ["kb", t("tabs.kb")],
              ["ai", t("tabs.ai")],
              ...(canManage || demoMode ? [["triage", t("tabs.triage")]] : []),
              ["notifications", t("tabs.notifications", "Notifications")],
              ["impact", t("tabs.impact", "Impact & Feedback")],
              ["services", t("tabs.services", "Campus Services")],
              ["iot", t("tabs.iot", "IoT & Assets")],
              ["integrations", t("tabs.integrations", "Integrations & API")],
              ["mobile", t("tabs.mobile", "Mobile & PWA")],
              ["scale", t("tabs.scale", "Scale & Tenants")],
              ["security", t("tabs.security", "Security & Privacy")],
              ["governance", t("tabs.governance")],
              ...(canViewAdmin ? [["admin", t("tabs.admin")]] : []),
            ].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={activeView === key} className="view-tab-btn" onClick={() => setActiveView(key)}>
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
            onClearFilters={() => { setSearchQuery(""); setStatusFilter("All"); setPriorityFilter("All"); setCategoryFilter("All"); }}
            onRefresh={handleRefresh}
            onExportCsv={() => { exportComplaintsToCsv(filteredComplaints); addToast(`Exported ${filteredComplaints.length} record(s) to CSV.`, "info"); }}
            onExportJson={() => { exportComplaintsToJson(filteredComplaints); addToast(`Exported ${filteredComplaints.length} record(s) to JSON.`, "info"); }}
            totalCount={scopedComplaints.length}
            filteredCount={filteredComplaints.length}
            selectedCount={canManage ? selectedIds.size : 0}
            onBulkStatus={async (status) => {
              const ids = Array.from(selectedIds);
              if (ids.length === 0) return;
              if (demoMode) {
                const today = new Date().toISOString().split("T")[0];
                setComplaints((prev) => prev.map((item) => (selectedIds.has(item.complaint_id) ? { ...item, status, resolution_date: status === "Resolved" ? today : null } : item)));
                setSelectedIds(new Set());
                return addToast(`Updated ${ids.length} complaint(s) to ${status} (Demo).`);
              }
              try {
                const d = await complaintsApi.bulkStatus(auth.accessToken, ids, status);
                await loadAllLiveData();
                setSelectedIds(new Set());
                addToast(d.message);
              } catch (err) {
                addToast(err.message, "error");
              }
            }}
            onBulkDelete={() => setConfirmState({ type: "bulk", title: `Delete ${selectedIds.size} complaint(s)?`, message: `This will permanently remove ${selectedIds.size} selected complaint record(s).` })}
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
            onToggleSelect={(id) => setSelectedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
            onToggleSelectAll={() => {
              const all = filteredComplaints.length > 0 && filteredComplaints.every((c) => selectedIds.has(c.complaint_id));
              setSelectedIds((prev) => {
                const n = new Set(prev);
                for (const item of filteredComplaints) if (all) n.delete(item.complaint_id); else n.add(item.complaint_id);
                return n;
              });
            }}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
            onEdit={(c) => { setEditingComplaint(c); setFormOpen(true); }}
            onStartProgress={(c) => updateComplaintFields(c.complaint_id, { status: "In Progress" })}
            onEscalate={(c) => updateComplaintFields(c.complaint_id, { status: "Escalated" })}
            onOpenResolve={(c) => setResolveTarget(c)}
            onRequestDelete={(c) => setConfirmState({ type: "single", complaint: c, title: `Delete ${c.complaint_id}?`, message: `Permanently delete ${c.student_name}'s ${c.category} complaint?` })}
            onUpvote={async (id) => {
              if (demoMode) {
                setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? { ...c, upvote_count: (c.upvote_count || 1) + 1 } : c)));
                return addToast(`Upvoted ${id}.`);
              }
              try {
                const d = await complaintsApi.upvote(auth.accessToken, id);
                setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? d : c)));
                addToast(`Upvoted ${id}.`);
              } catch (err) {
                addToast(err.message, "error");
              }
            }}
            canManage={canManage}
          />
        )}

        {activeView === "board" && (
          <KanbanBoard
            complaints={filteredComplaints}
            onViewDetails={(c) => setDetailId(c.complaint_id)}
            onStartProgress={(c) => updateComplaintFields(c.complaint_id, { status: "In Progress" })}
            onEscalate={(c) => updateComplaintFields(c.complaint_id, { status: "Escalated" })}
            onOpenResolve={(c) => setResolveTarget(c)}
          />
        )}

        {activeView === "calendar" && <CalendarView complaints={scopedComplaints} onViewDetails={(c) => setDetailId(c.complaint_id)} />}
        {activeView === "map" && (
          <Suspense
            fallback={
              <div className="panel-card skeleton-panel" aria-busy="true">
                <div className="skeleton-block" style={{ height: "28px", width: "42%" }} />
                <div className="skeleton-block" style={{ height: "240px", width: "100%" }} />
              </div>
            }
          >
            <CampusMapView
              complaints={scopedComplaints}
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onViewDetails={(c) => setDetailId(c.complaint_id)}
              onReportAtRoom={(pt) => {
                setEditingComplaint({
                  location: pt.location,
                  category: pt.category,
                  campus_zone: pt.campus_zone,
                });
                setFormOpen(true);
              }}
              onToast={addToast}
            />
          </Suspense>
        )}
        <Suspense
          fallback={
            <div className="panel-card skeleton-panel" aria-busy="true">
              <div className="skeleton-block" style={{ height: "24px", width: "36%" }} />
              <div className="skeleton-block" style={{ height: "160px", width: "100%" }} />
            </div>
          }
        >
          {activeView === "analytics" && (
            <AnalyticsSuiteView
              complaints={scopedComplaints}
              assets={assets}
              budgets={budgets}
              appointments={appointments}
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onOpenTicket={(id) => setDetailId(id)}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "services" && (
            <CampusServicesHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "iot" && (
            <IotFacilityHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "integrations" && (
            <IntegrationsHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "mobile" && (
            <MobilePwaHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onOpenTicket={(id) => setDetailId(id)}
              onOpenSos={() => setSosOpen(true)}
              onPrefillComplaint={(pt) => {
                setEditingComplaint({
                  location: pt.location || "",
                  category: pt.category || "Other",
                  campus_zone: pt.campus_zone || "",
                  description: pt.description || "",
                });
                setFormOpen(true);
              }}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "scale" && (
            <ScaleMultiTenantHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onOpenTicket={(id) => setDetailId(id)}
              onToast={addToast}
              t={t}
            />
          )}
          {activeView === "security" && (
            <SecurityPrivacyHubView
              currentUser={currentUser}
              accessToken={auth.accessToken}
              demoMode={demoMode}
              onToast={addToast}
              t={t}
            />
          )}
        {activeView === "governance" && (
          <GovernanceHubView
            complaints={complaints}
            appointments={appointments}
            assets={assets}
            budgets={budgets}
            polls={polls}
            currentUser={currentUser}
            demoMode={demoMode}
            accessToken={auth.accessToken}
            onPrefillLocation={(pt) => {
              setEditingComplaint({ location: pt.label, category: pt.category, campus_zone: pt.zone });
              setFormOpen(true);
            }}
            onSetAppointments={setAppointments}
            onSetAssets={setAssets}
            onSetBudgets={setBudgets}
            onSetPolls={setPolls}
            onToast={addToast}
          />
        )}
        {activeView === "kb" && (
          <KnowledgeBaseView
            articles={kbArticles}
            lang={lang}
            canEdit={canManage}
            onVoteHelpful={async (id) => {
              if (demoMode) return setKbArticles((prev) => prev.map((a) => (a._id === id ? { ...a, helpfulCount: (a.helpfulCount || 0) + 1 } : a)));
              const updated = await kbApi.voteHelpful(id).catch(() => null);
              if (updated) setKbArticles((prev) => prev.map((a) => (a._id === id ? updated : a)));
            }}
            onCreateArticle={async (form) => {
              if (demoMode) {
                setKbArticles((prev) => [{ _id: `kb-${Date.now()}`, ...form, steps: form.steps.split("\n").filter(Boolean), tags: form.tags.split(",").map((s) => s.trim()).filter(Boolean), helpfulCount: 1 }, ...prev]);
                return addToast("Published Knowledge Base article (Demo).");
              }
              try {
                const created = await kbApi.create(auth.accessToken, form);
                setKbArticles((prev) => [created, ...prev]);
                addToast("Published Knowledge Base article.");
              } catch (err) {
                addToast(err.message, "error");
              }
            }}
          />
        )}
        {activeView === "ai" && (
          <AiPredictionPanel
            complaints={complaints}
            serverPredictions={serverPredictions}
            onFilterCategory={(cat) => { setCategoryFilter(cat); setActiveView("records"); }}
          />
        )}
        {activeView === "triage" && (canManage || demoMode) && (
          <TriageHubView
            complaints={complaints}
            currentUser={currentUser}
            demoMode={demoMode}
            accessToken={auth.accessToken}
            onOpenTicket={(id) => setDetailId(id)}
            onRefreshComplaints={handleRefresh}
            onToast={addToast}
          />
        )}
        {activeView === "notifications" && (
          <NotificationCenterView
            currentUser={currentUser}
            accessToken={auth.accessToken}
            demoMode={demoMode}
            onToast={addToast}
            t={t}
          />
        )}
        {activeView === "impact" && (
          <FeedbackImpactView
            currentUser={currentUser}
            accessToken={auth.accessToken}
            demoMode={demoMode}
            onToast={addToast}
            t={t}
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
            demoMode={demoMode}
            accessToken={auth.accessToken}
            onToast={addToast}
            onSaveConfig={async (nextCfg) => {
              if (demoMode) { setConfig((prev) => ({ ...prev, ...nextCfg })); return addToast("Saved system configuration (Demo)."); }
              try { setConfig(await adminApi.saveConfig(auth.accessToken, nextCfg)); addToast("Saved system configuration."); } catch (err) { addToast(err.message, "error"); }
            }}
            onToggleUserAvailability={async (id, isAvailable) => {
              if (demoMode) { setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, isAvailable } : u))); return addToast("Updated staff availability (Demo)."); }
              try { const updated = await adminApi.updateUser(auth.accessToken, id, { isAvailable }); setUsers((prev) => prev.map((u) => (u.id === id ? updated : u))); addToast("Updated staff availability."); } catch (err) { addToast(err.message, "error"); }
            }}
            onChangeUserRole={async (id, role) => {
              if (demoMode) { setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, role } : u))); return addToast(`Updated role to ${role} (Demo).`); }
              try { const updated = await adminApi.updateUser(auth.accessToken, id, { role }); setUsers((prev) => prev.map((u) => (u.id === id ? updated : u))); addToast(`Updated role to ${role}.`); } catch (err) { addToast(err.message, "error"); }
            }}
            onRunScheduledReport={async () => {
              if (demoMode) return addToast("Dispatched weekly summary to admin@campus.edu (Demo).", "info");
              try { const d = await adminApi.runScheduledReport(auth.accessToken); addToast(d.message, "info"); } catch (err) { addToast(err.message, "error"); }
            }}
            onArchiveOld={async (days) => {
              if (demoMode) return addToast(`Archived resolved tickets older than ${days} days (Demo).`);
              try { const d = await adminApi.archive(auth.accessToken, days); await loadAllLiveData(); addToast(d.message); } catch (err) { addToast(err.message, "error"); }
            }}
            onExportBackup={async () => {
              try {
                const payload = demoMode ? { exportedAt: new Date().toISOString(), version: "3.3.0", complaints, knowledgeBase: kbArticles, config, users } : await adminApi.exportBackup(auth.accessToken);
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `cms-full-backup-${new Date().toISOString().split("T")[0]}.json`;
                a.click();
                URL.revokeObjectURL(url);
                addToast("Full system backup exported.");
              } catch (err) { addToast(err.message, "error"); }
            }}
            onRestoreBackup={async (parsed) => {
              if (demoMode) {
                if (Array.isArray(parsed.complaints)) setComplaints(parsed.complaints);
                if (Array.isArray(parsed.knowledgeBase)) setKbArticles(parsed.knowledgeBase);
                if (parsed.config) setConfig(parsed.config);
                return addToast("Restored backup into Demo Mode.");
              }
              try { const d = await adminApi.restoreBackup(auth.accessToken, parsed); await loadAllLiveData(); addToast(d.message); } catch (err) { addToast(err.message, "error"); }
            }}
            onSyncErp={async () => {
              if (demoMode) return addToast("Synced 1,420 records with CampusSIS ERP (Demo).");
              try { const d = await adminApi.erpSync(auth.accessToken); addToast(d.message); } catch (err) { addToast(err.message, "error"); }
            }}
          />
        )}
        </Suspense>
      </main>

      <AuthDialog
        open={authOpen}
        currentUser={currentUser}
        accessToken={auth.accessToken}
        onClose={() => setAuthOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
        onSsoLogin={handleSsoLogin}
        onDemoSwitch={handleDemoSwitch}
        demoMode={demoMode}
        onToast={addToast}
      />
      <EmergencySosDialog
        open={sosOpen}
        onClose={() => setSosOpen(false)}
        currentUser={currentUser}
        onTriggerSos={async (sosPayload) => {
          if (demoMode) {
            const nextId = getNextComplaintId(complaints);
            setComplaints((prev) => [
              {
                ...sosPayload,
                complaint_id: nextId,
                tracking_token: `SOS-${Math.floor(1000 + Math.random() * 9000)}`,
                is_emergency: true,
                category: "Safety & Ethics",
                department: "Campus Safety & Grievance Cell",
                priority: "High",
                priority_score: 125,
                status: "Escalated",
                assigned_to: "Chief Safety Officer",
                date_submitted: new Date().toISOString().split("T")[0],
                sla_hours: 1,
                is_overdue: false,
                history: [{ action: "EMERGENCY SOS TRIGGERED", status: "Escalated", actor: sosPayload.student_name, timestamp: new Date().toISOString() }],
                comments: [],
              },
              ...prev,
            ]);
            return addToast(`SOS DISPATCHED (${nextId}) — Security & Medical Teams notified!`, "error");
          }
          try {
            const created = await governanceApi.triggerSos(auth.accessToken, sosPayload);
            setComplaints((prev) => [created, ...prev]);
            addToast(`SOS DISPATCHED (${created.complaint_id}) — Immediate alerts sent!`, "error");
          } catch (err) {
            addToast(err.message, "error");
          }
        }}
      />
      <TicketTrackerDialog open={trackerOpen} complaints={complaints} onLookupApi={(k) => (demoMode ? null : complaintsApi.track(k))} onClose={() => setTrackerOpen(false)} onOpenFullDetail={(c) => setDetailId(c.complaint_id)} />
      <ComplaintFormDialog
        key={editingComplaint?.complaint_id || editingComplaint?.location || (formOpen ? "new-form" : "closed")}
        open={formOpen}
        initialComplaint={editingComplaint}
        currentUser={currentUser}
        complaints={complaints}
        kbArticles={kbArticles}
        demoMode={demoMode}
        submitting={formSubmitting}
        onClose={() => { setFormOpen(false); setEditingComplaint(null); }}
        onSubmit={handleFormSubmit}
        onSaveOfflineDraft={(draftPayload) => {
          const next = enqueueOfflineDraft(draftPayload);
          setOfflineDrafts(next);
          addToast(`Saved offline draft (${next.length} queued for auto-sync).`, "info");
        }}
        onUpvoteDuplicate={async (dupId) => {
          if (demoMode) setComplaints((prev) => prev.map((c) => (c.complaint_id === dupId ? { ...c, upvote_count: (c.upvote_count || 1) + 1 } : c)));
          else { const d = await complaintsApi.upvote(auth.accessToken, dupId).catch(() => null); if (d) setComplaints((prev) => prev.map((c) => (c.complaint_id === dupId ? d : c))); }
          setFormOpen(false);
          addToast(`Upvoted ${dupId}.`);
        }}
        onSelfSolved={async (art) => {
          if (!demoMode) await kbApi.voteHelpful(art._id).catch(() => {});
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
        onConfirm={async (id, feedback) => {
          setResolveSubmitting(true);
          try { await updateComplaintFields(id, { status: "Resolved", feedback, resolution_date: new Date().toISOString().split("T")[0] }); setResolveTarget(null); } finally { setResolveSubmitting(false); }
        }}
      />
      <DetailDialog
        key={activeDetailComplaint?.complaint_id || "detail-closed"}
        open={Boolean(activeDetailComplaint)}
        complaint={activeDetailComplaint}
        currentUser={currentUser}
        demoMode={demoMode}
        accessToken={auth.accessToken}
        onClose={() => setDetailId(null)}
        onUpdateFields={updateComplaintFields}
        onOpenResolve={(c) => setResolveTarget(c)}
        onReplaceComplaint={(updated) =>
          setComplaints((prev) =>
            prev.map((c) => (c.complaint_id === updated.complaint_id ? updated : c))
          )
        }
        onToast={addToast}
        onAddComment={async (id, commentPayload) => {
          if (demoMode) {
            setComplaints((prev) => prev.map((item) => (item.complaint_id === id ? { ...item, comments: [...(item.comments || []), { _id: `demo-${Date.now()}`, ...commentPayload, created_at: new Date().toISOString() }] } : item)));
            return addToast("Comment posted (Demo).");
          }
          const data = await complaintsApi.addComment(auth.accessToken, id, commentPayload);
          setComplaints((prev) => prev.map((item) => (item.complaint_id === id ? data : item)));
          addToast("Comment posted.");
        }}
        onSubmitSurvey={async (id, survey) => {
          if (demoMode) { setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? { ...c, rating: survey.overall, survey } : c))); return addToast("Thank you for your satisfaction feedback!"); }
          try { const data = await complaintsApi.survey(auth.accessToken, id, survey); setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? data : c))); addToast("Satisfaction survey submitted!"); } catch (err) { addToast(err.message, "error"); }
        }}
        onReopen={async (id, reason) => {
          if (demoMode) { setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? { ...c, status: "In Progress", resolution_date: null, reopen_count: (c.reopen_count || 0) + 1 } : c))); return addToast(`Reopened ${id}.`); }
          try { const data = await complaintsApi.reopen(auth.accessToken, id, reason); setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? data : c))); addToast(`Reopened ${id}.`); } catch (err) { addToast(err.message, "error"); }
        }}
        onUpvote={async (id) => {
          if (demoMode) { setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? { ...c, upvote_count: (c.upvote_count || 1) + 1 } : c))); return addToast(`Upvoted ${id}.`); }
          try { const data = await complaintsApi.upvote(auth.accessToken, id); setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? data : c))); addToast(`Upvoted ${id}.`); } catch (err) { addToast(err.message, "error"); }
        }}
        onApprovalAction={async (id, payload) => {
          if (demoMode) {
            const nextStatus = payload.action === "request" ? "Pending HOD Approval" : payload.action === "approve" ? "Approved" : "Rejected";
            setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? { ...c, approval: { ...(c.approval || {}), required: true, status: nextStatus, note: payload.note } } : c)));
            return addToast(`Approval status: ${nextStatus} (Demo).`);
          }
          try { const data = await complaintsApi.approval(auth.accessToken, id, payload); setComplaints((prev) => prev.map((c) => (c.complaint_id === id ? data : c))); addToast(`Workflow updated: ${data.approval?.status}.`); } catch (err) { addToast(err.message, "error"); }
        }}
      />
      <ConfirmDialog open={Boolean(confirmState)} title={confirmState?.title || "Confirm Deletion"} message={confirmState?.message || ""} busy={deleteBusy} onCancel={() => setConfirmState(null)} onConfirm={handleConfirmDelete} />
      <ChatbotWidget
        demoMode={demoMode}
        accessToken={auth.accessToken}
        complaints={complaints}
        kbArticles={kbArticles}
        onPrefillComplaint={(draft) => {
          setEditingComplaint(draft);
          setFormOpen(true);
        }}
        onOpenTicket={(tid) => setDetailId(tid)}
        onOpenSos={() => setSosOpen(true)}
        onOpenKb={() => setActiveView("kb")}
      />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        commands={[
          { id: "new-complaint", group: "Quick Action", label: "Submit New Complaint", keywords: "create file grievance", shortcut: "N", action: () => { setEditingComplaint(null); setFormOpen(true); } },
          { id: "open-sos", group: "Safety", label: "Trigger Emergency SOS Alert", keywords: "emergency security panic", action: () => setSosOpen(true) },
          { id: "open-tracker", group: "Quick Action", label: "Track Ticket / QR Lookup", keywords: "token status track", shortcut: "T", action: () => setTrackerOpen(true) },
          { id: "view-records", group: "Navigate", label: "Go to Records Table", keywords: "complaints list", action: () => setActiveView("records") },
          { id: "view-board", group: "Navigate", label: "Go to Kanban Board", keywords: "workflow columns", action: () => setActiveView("board") },
          { id: "view-analytics", group: "Navigate", label: "Go to Analytics Suite", keywords: "charts forecast metrics", action: () => setActiveView("analytics") },
          { id: "view-services", group: "Navigate", label: "Go to Campus Services Hub", keywords: "hostel mess transport lost found", action: () => setActiveView("services") },
          { id: "view-iot", group: "Navigate", label: "Go to IoT & Facility Hub", keywords: "sensors maintenance spare parts", action: () => setActiveView("iot") },
          { id: "view-integrations", group: "Navigate", label: "Go to Integrations & API Hub", keywords: "bots webhooks erp calendar", action: () => setActiveView("integrations") },
          { id: "view-mobile", group: "Navigate", label: "Go to Mobile & Offline PWA Hub", keywords: "capacitor dexie push biometrics", action: () => setActiveView("mobile") },
          { id: "view-scale", group: "Navigate", label: "Go to Scale & Multi-Tenant Hub", keywords: "redis cache storage tenants", action: () => setActiveView("scale") },
          { id: "view-security", group: "Navigate", label: "Go to Security & Privacy Hub", keywords: "passkeys rbac audit dpdp gdpr", action: () => setActiveView("security") },
          { id: "open-whats-new", group: "Release v5.0", label: "Open What's New & Feature Flags", keywords: "changelog flags release", shortcut: "W", action: () => setWhatsNewOpen(true) },
          { id: "open-tour", group: "Help", label: "Start Guided Role Onboarding Tour", keywords: "walkthrough onboarding help", shortcut: "G", action: () => setTourOpen(true) },
          { id: "open-shortcuts", group: "Help", label: "View Keyboard Shortcuts (?)", keywords: "hotkeys keyboard", shortcut: "?", action: () => setShortcutsOpen(true) },
        ]}
      />
      <KeyboardShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <OnboardingTourModal
        open={tourOpen}
        role={currentUser?.role || "Student"}
        onClose={() => setTourOpen(false)}
      />
      <WhatsNewModal
        open={whatsNewOpen}
        onClose={() => setWhatsNewOpen(false)}
        whatsNew={whatsNewData}
        featureFlags={featureFlags}
        isAdmin={["Administrator", "Super Administrator"].includes(currentUser?.role)}
        onToggleFlag={async (flagKey, nextEnabled) => {
          if (demoMode || !auth.accessToken) {
            setFeatureFlags((prev) =>
              prev.map((f) => (f.key === flagKey ? { ...f, enabled: nextEnabled } : f))
            );
            return addToast(`Feature flag ${flagKey} → ${nextEnabled ? "ON" : "OFF"} (Demo).`, "info");
          }
          try {
            const res = await releaseApi.updateFlag(auth.accessToken, flagKey, {
              enabled: nextEnabled,
            });
            const updatedFlag = res?.flag || res;
            setFeatureFlags((prev) =>
              prev.map((f) => (f.key === flagKey ? { ...f, enabled: updatedFlag.enabled } : f))
            );
            addToast(`Feature flag ${flagKey} → ${updatedFlag.enabled ? "ON" : "OFF"}.`, "info");
          } catch (err) {
            addToast(err.message, "error");
          }
        }}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
