import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnalyticsPanel } from "./components/AnalyticsPanel.jsx";
import { ComplaintFormDialog } from "./components/ComplaintFormDialog.jsx";
import { ComplaintTable } from "./components/ComplaintTable.jsx";
import { ConfirmDialog } from "./components/ConfirmDialog.jsx";
import { DetailDialog } from "./components/DetailDialog.jsx";
import { FilterToolbar } from "./components/FilterToolbar.jsx";
import { IconAlert, IconPlus, IconShieldCheck } from "./components/Icons.jsx";
import { KanbanBoard } from "./components/KanbanBoard.jsx";
import { ResolveDialog } from "./components/ResolveDialog.jsx";
import { StatsGrid } from "./components/StatsGrid.jsx";
import { ThemeControl } from "./components/ThemeControl.jsx";
import { ToastContainer } from "./components/ToastContainer.jsx";
import {
  API_BASE_URL,
  DEMO_COMPLAINTS,
  exportComplaintsToCsv,
  exportComplaintsToJson,
  getAssignedPerson,
  getNextComplaintId,
  sortComplaintList,
} from "./constants/complaints.js";

export default function App() {
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [demoMode, setDemoMode] = useState(false);

  // Navigation & Filters
  const [activeView, setActiveView] = useState("records");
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

  const [detailId, setDetailId] = useState(null);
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

  const loadComplaintsFromApi = useCallback(async (signal) => {
    const response = await fetch(`${API_BASE_URL}/complaints`, { signal });
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.message || "Failed to fetch complaints");
    }
    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("Unexpected response from backend");
    }
    return data;
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function initialize() {
      try {
        const data = await loadComplaintsFromApi(controller.signal);
        setComplaints(data);
        setError("");
        setDemoMode(false);
      } catch (err) {
        if (err.name === "AbortError") return;
        setError(
          `Unable to reach the backend/MongoDB at ${API_BASE_URL}. Start MongoDB and the Express server, or launch Demo Mode.`
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void initialize();
    return () => controller.abort();
  }, [loadComplaintsFromApi]);

  const handleRefresh = async () => {
    if (demoMode) {
      addToast("Demo Mode is active (local preview data).", "info");
      return;
    }
    setRefreshing(true);
    try {
      const data = await loadComplaintsFromApi();
      setComplaints(data);
      setError("");
      addToast("Complaints synced with database.", "info");
    } catch (err) {
      setError(
        `Connection failed: ${err.message}. Check that the backend and MongoDB are running.`
      );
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
    setSelectedIds(new Set());
    addToast("Demo Mode enabled with sample campus complaints.", "info");
  };

  const exitDemoModeAndRetry = async () => {
    setDemoMode(false);
    setLoading(true);
    try {
      const data = await loadComplaintsFromApi();
      setComplaints(data);
      setError("");
      addToast("Connected to live MongoDB backend.", "success");
    } catch {
      setError(
        `Still unable to reach backend at ${API_BASE_URL}. Ensure MongoDB and Express are running.`
      );
    } finally {
      setLoading(false);
    }
  };

  // Filtered & Sorted list
  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = complaints.filter((c) => {
      if (statusFilter !== "All" && c.status !== statusFilter) return false;
      if (priorityFilter !== "All" && c.priority !== priorityFilter) return false;
      if (categoryFilter !== "All" && c.category !== categoryFilter) return false;

      if (q) {
        const haystack = [
          c.complaint_id,
          c.student_name,
          c.student_id,
          c.category,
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
    complaints,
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
      if (next.has(complaintId)) {
        next.delete(complaintId);
      } else {
        next.add(complaintId);
      }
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
          const nowIso = new Date().toISOString();
          setComplaints((prev) =>
            prev.map((item) =>
              item.complaint_id === editingComplaint.complaint_id
                ? {
                    ...item,
                    ...payload,
                    history: [
                      ...(item.history || []),
                      {
                        action: "Details Updated",
                        status: item.status,
                        note: "Complaint fields updated.",
                        actor: "Staff",
                        timestamp: nowIso,
                      },
                    ],
                  }
                : item
            )
          );
          addToast(`Updated ${editingComplaint.complaint_id} (Demo).`);
        } else {
          const res = await fetch(
            `${API_BASE_URL}/complaints/${encodeURIComponent(
              editingComplaint.complaint_id
            )}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Could not update complaint");
          setComplaints((prev) =>
            prev.map((c) =>
              c.complaint_id === data.complaint_id ? data : c
            )
          );
          addToast(`Updated ${data.complaint_id}.`);
        }
      } else {
        const today = new Date().toISOString().split("T")[0];
        const newId = getNextComplaintId(complaints);
        const newComplaint = {
          complaint_id: newId,
          ...payload,
          assigned_to: payload.assigned_to || getAssignedPerson(payload.category),
          status: "Pending",
          date_submitted: today,
          resolution_date: null,
          feedback: null,
          rating: null,
        };

        if (demoMode) {
          const demoEntry = {
            ...newComplaint,
            history: [
              {
                action: "Submitted",
                status: "Pending",
                note: `Complaint logged under ${newComplaint.category}.`,
                actor: newComplaint.student_name,
                timestamp: new Date().toISOString(),
              },
            ],
            comments: [],
          };
          setComplaints((prev) => [...prev, demoEntry]);
          addToast(`Submitted complaint ${newId} (Demo).`);
        } else {
          const res = await fetch(`${API_BASE_URL}/complaints`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newComplaint),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Could not submit complaint");
          setComplaints((prev) => [...prev, data]);
          addToast(`Submitted complaint ${data.complaint_id}.`);
        }
      }

      setFormOpen(false);
      setEditingComplaint(null);
    } catch (err) {
      addToast(err.message, "error");
    } finally {
      setFormSubmitting(false);
    }
  };

  // Update Complaint Fields / Status
  const updateComplaintFields = async (complaintId, updates) => {
    const payload = { ...updates };
    if (payload.status === "Resolved" && !payload.resolution_date) {
      payload.resolution_date = new Date().toISOString().split("T")[0];
    } else if (payload.status && payload.status !== "Resolved") {
      payload.resolution_date = null;
      if (payload.status === "Pending" || payload.status === "In Progress") {
        payload.feedback = null;
      }
    }

    if (demoMode) {
      const nowIso = new Date().toISOString();
      setComplaints((prev) =>
        prev.map((item) => {
          if (item.complaint_id !== complaintId) return item;
          const actionText = payload.status
            ? `Status changed: ${item.status} → ${payload.status}`
            : payload.assigned_to
            ? "Reassigned"
            : payload.rating
            ? "Satisfaction Rated"
            : "Updated";
          return {
            ...item,
            ...payload,
            history: [
              ...(item.history || []),
              {
                action: actionText,
                status: payload.status || item.status,
                note: payload.feedback || `Updated ${complaintId}.`,
                actor: "Staff",
                timestamp: nowIso,
              },
            ],
          };
        })
      );
      addToast(`Updated ${complaintId} (Demo).`);
      return;
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/complaints/${encodeURIComponent(complaintId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not update complaint");

      setComplaints((prev) =>
        prev.map((item) =>
          item.complaint_id === complaintId ? data : item
        )
      );
      addToast(
        payload.status
          ? `${complaintId} moved to ${payload.status}.`
          : `Updated ${complaintId}.`
      );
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
            ? {
                ...item,
                comments: [...(item.comments || []), created],
                history: [
                  ...(item.history || []),
                  {
                    action: "Comment Added",
                    status: item.status,
                    note: `${created.author}: ${created.message}`,
                    actor: created.author,
                    timestamp: created.created_at,
                  },
                ],
              }
            : item
        )
      );
      addToast("Comment posted (Demo).");
      return;
    }

    try {
      const res = await fetch(
        `${API_BASE_URL}/complaints/${encodeURIComponent(complaintId)}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(commentPayload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not add comment");

      setComplaints((prev) =>
        prev.map((item) =>
          item.complaint_id === complaintId ? data : item
        )
      );
      addToast("Comment posted.");
    } catch (err) {
      addToast(err.message, "error");
    }
  };

  const handleBulkStatus = async (status) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    if (demoMode) {
      const today = new Date().toISOString().split("T")[0];
      const nowIso = new Date().toISOString();
      setComplaints((prev) =>
        prev.map((item) => {
          if (!selectedIds.has(item.complaint_id)) return item;
          return {
            ...item,
            status,
            resolution_date: status === "Resolved" ? today : null,
            feedback:
              status === "Resolved"
                ? item.feedback || "Issue resolved via bulk update."
                : status === "Escalated"
                ? item.feedback
                : null,
            history: [
              ...(item.history || []),
              {
                action: `Status updated to ${status}`,
                status,
                note: `Bulk status update to ${status}.`,
                actor: "Staff",
                timestamp: nowIso,
              },
            ],
          };
        })
      );
      setSelectedIds(new Set());
      addToast(`Updated ${ids.length} complaint(s) to ${status} (Demo).`);
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/complaints/bulk-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ complaint_ids: ids, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Bulk update failed");

      const refreshed = await loadComplaintsFromApi();
      setComplaints(refreshed);
      setSelectedIds(new Set());
      addToast(data.message);
    } catch (err) {
      addToast(err.message, "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmState) return;
    setDeleteBusy(true);

    try {
      if (confirmState.type === "single") {
        const targetId = confirmState.complaint.complaint_id;
        if (demoMode) {
          setComplaints((prev) =>
            prev.filter((c) => c.complaint_id !== targetId)
          );
        } else {
          const res = await fetch(
            `${API_BASE_URL}/complaints/${encodeURIComponent(targetId)}`,
            { method: "DELETE" }
          );
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Delete failed");
          setComplaints((prev) =>
            prev.filter((c) => c.complaint_id !== targetId)
          );
        }
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(targetId);
          return next;
        });
        if (detailId === targetId) setDetailId(null);
        addToast(`Deleted complaint ${targetId}.`);
      } else if (confirmState.type === "bulk") {
        const ids = Array.from(selectedIds);
        if (demoMode) {
          setComplaints((prev) =>
            prev.filter((c) => !selectedIds.has(c.complaint_id))
          );
        } else {
          const res = await fetch(`${API_BASE_URL}/complaints/bulk-delete`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ complaint_ids: ids }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Bulk delete failed");
          setComplaints((prev) =>
            prev.filter((c) => !selectedIds.has(c.complaint_id))
          );
        }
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
      <header className="app-header">
        <div className="brand-block">
          <div className="brand-icon">
            <IconShieldCheck size={24} />
          </div>
          <div>
            <h1 className="app-title">Smart Complaint Management</h1>
            <div className="app-subtitle-row">
              <p className="app-subtitle">
                Campus Issue Triage, Resolution &amp; Analytics
              </p>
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
                    ? "Backend Offline"
                    : "MongoDB Connected"}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="header-actions">
          <ThemeControl />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingComplaint(null);
              setFormOpen(true);
            }}
          >
            <IconPlus size={18} />
            <span>Submit Complaint</span>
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
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={handleRefresh}
            >
              Retry Connection
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={enableDemoMode}
            >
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
              Viewing interactive Demo Mode data in browser memory. Changes are not persisted to MongoDB.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={exitDemoModeAndRetry}
          >
            Reconnect to MongoDB
          </button>
        </div>
      )}

      <StatsGrid
        complaints={complaints}
        activeStatus={statusFilter}
        onSelectStatus={(nextStatus) => {
          setStatusFilter(nextStatus);
          if (activeView === "analytics") setActiveView("records");
        }}
      />

      <main className="workspace-panel">
        <div className="workspace-top">
          <h2 className="workspace-heading">
            {activeView === "records"
              ? "Complaint Records"
              : activeView === "board"
              ? "Workflow Board"
              : "Analytics & Insights"}
          </h2>

          <div role="tablist" aria-label="Workspace views" className="view-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "records"}
              className="view-tab-btn"
              onClick={() => setActiveView("records")}
            >
              Records Table
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "board"}
              className="view-tab-btn"
              onClick={() => setActiveView("board")}
            >
              Kanban Board
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "analytics"}
              className="view-tab-btn"
              onClick={() => setActiveView("analytics")}
            >
              Analytics
            </button>
          </div>
        </div>

        {activeView !== "analytics" && (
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
            totalCount={complaints.length}
            filteredCount={filteredComplaints.length}
            selectedCount={selectedIds.size}
            onBulkStatus={handleBulkStatus}
            onBulkDelete={() =>
              setConfirmState({
                type: "bulk",
                title: `Delete ${selectedIds.size} complaint(s)?`,
                message: `This will permanently remove ${selectedIds.size} selected complaint record(s). This action cannot be undone.`,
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
                message: `Are you sure you want to permanently delete ${c.student_name}'s ${c.category} complaint?`,
              })
            }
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

        {activeView === "analytics" && <AnalyticsPanel complaints={complaints} />}
      </main>

      <ComplaintFormDialog
        key={editingComplaint?.complaint_id || (formOpen ? "new-form" : "closed")}
        open={formOpen}
        initialComplaint={editingComplaint}
        submitting={formSubmitting}
        onClose={() => {
          setFormOpen(false);
          setEditingComplaint(null);
        }}
        onSubmit={handleFormSubmit}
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
        onClose={() => setDetailId(null)}
        onUpdateFields={updateComplaintFields}
        onOpenResolve={(c) => setResolveTarget(c)}
        onAddComment={handleAddComment}
        onRate={(id, rating) => updateComplaintFields(id, { rating })}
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
