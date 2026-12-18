import { getSlaStatusInfo } from "../constants/complaints.js";
import {
  IconClock,
  IconEdit,
  IconEye,
  IconLock,
  IconMessage,
  IconPaperclip,
  IconPriority,
  IconSortArrow,
  IconStar,
  IconStatus,
  IconThumbsUp,
  IconTrash,
} from "./Icons.jsx";

const COLUMNS = [
  { key: "complaint_id", label: "ID", sortable: true },
  { key: "student_name", label: "Reporter", sortable: true },
  { key: "category", label: "Category & Zone", sortable: true },
  { key: "description", label: "Description", sortable: false },
  { key: "priority_score", label: "Priority", sortable: true },
  { key: "status", label: "Status & SLA", sortable: true },
  { key: "assigned_to", label: "Assigned To", sortable: true },
  { key: "date_submitted", label: "Submitted", sortable: true },
];

export function ComplaintTable({
  complaints,
  loading,
  sortConfig,
  sortAnnouncement,
  onSort,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onViewDetails,
  onEdit,
  onStartProgress,
  onEscalate,
  onOpenResolve,
  onRequestDelete,
  onUpvote,
  canManage,
}) {
  const allVisibleSelected =
    complaints.length > 0 &&
    complaints.every((c) => selectedIds.has(c.complaint_id));

  if (loading) {
    return (
      <div className="table-skeleton" aria-busy="true" aria-label="Loading complaints">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="skeleton-row" />
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">
        {sortAnnouncement}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="records-table-caption"
        className="table-wrapper"
      >
        <table className="complaints-table">
          <caption id="records-table-caption" className="visually-hidden">
            Complaint records table. Click sortable column headers to reorder rows.
          </caption>

          <thead>
            <tr>
              <th scope="col" className="col-checkbox">
                <input
                  type="checkbox"
                  aria-label="Select all visible complaints"
                  checked={allVisibleSelected}
                  onChange={onToggleSelectAll}
                  disabled={complaints.length === 0}
                />
              </th>

              {COLUMNS.map((col) => {
                const isSorted = sortConfig.key === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={isSorted ? sortConfig.direction : undefined}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        className="sort-header-btn"
                        aria-description="Sortable"
                        onClick={() => onSort(col.key, col.label)}
                      >
                        <span>{col.label}</span>
                        <IconSortArrow />
                      </button>
                    ) : (
                      <span>{col.label}</span>
                    )}
                  </th>
                );
              })}

              <th scope="col">Actions</th>
            </tr>
          </thead>

          <tbody>
            {complaints.length === 0 ? (
              <tr>
                <td colSpan={10} className="empty-table-cell">
                  <div className="empty-state">
                    <p className="empty-state-title">No matching complaints</p>
                    <p className="empty-state-subtitle">
                      Try adjusting your search or filter criteria, or submit a new complaint.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              complaints.map((complaint) => {
                const isSelected = selectedIds.has(complaint.complaint_id);
                const commentCount = complaint.comments?.length || 0;
                const attachmentCount = complaint.attachments?.length || 0;
                const priorityClass = `badge-priority-${(complaint.priority || "Medium").toLowerCase()}`;
                const statusSlug = (complaint.status || "Pending").toLowerCase().replace(/\s+/g, "-");
                const statusClass = `badge-status-${statusSlug}`;
                const sla = getSlaStatusInfo(complaint);

                return (
                  <tr
                    key={complaint._id || complaint.complaint_id}
                    className={isSelected ? "is-selected" : undefined}
                  >
                    <td className="col-checkbox" data-label="Select">
                      <input
                        type="checkbox"
                        aria-label={`Select complaint ${complaint.complaint_id}`}
                        checked={isSelected}
                        onChange={() => onToggleSelect(complaint.complaint_id)}
                      />
                    </td>

                    <th scope="row" className="cell-id" data-label="ID">
                      <button
                        type="button"
                        className="id-link-btn"
                        onClick={() => onViewDetails(complaint)}
                      >
                        {complaint.complaint_id}
                      </button>
                      {complaint.tracking_token && (
                        <div className="cell-sub">{complaint.tracking_token}</div>
                      )}
                    </th>

                    <td data-label="Reporter">
                      <div className="student-cell">
                        <span className="student-name">
                          {complaint.is_anonymous && <IconLock size={12} />} {complaint.student_name}
                        </span>
                        <span className="cell-sub">
                          {complaint.reporter_role || "Student"}
                          {complaint.student_id && complaint.student_id !== "PROTECTED"
                            ? ` · ${complaint.student_id}`
                            : ""}
                        </span>
                      </div>
                    </td>

                    <td data-label="Category & Zone">
                      <div className="category-cell">
                        <span className="category-pill">{complaint.category}</span>
                        <span className="cell-sub">
                          {complaint.campus_zone || complaint.location || "Main Campus"}
                        </span>
                      </div>
                    </td>

                    <td className="cell-description" data-label="Description">
                      <p className="description-clamp" title={complaint.description}>
                        {complaint.description}
                      </p>
                      <div className="description-meta">
                        {complaint.approval?.status && complaint.approval.status !== "None" && (
                          <span className="meta-chip meta-chip-approval">
                            {complaint.approval.status}
                          </span>
                        )}
                        {attachmentCount > 0 && (
                          <span className="meta-chip">
                            <IconPaperclip size={11} />
                            <span>{attachmentCount}</span>
                          </span>
                        )}
                        {commentCount > 0 && (
                          <span className="meta-chip">
                            <IconMessage size={11} />
                            <span>{commentCount}</span>
                          </span>
                        )}
                        {complaint.rating && (
                          <span className="meta-chip meta-chip-star">
                            <IconStar filled size={11} />
                            <span>{complaint.rating}/5</span>
                          </span>
                        )}
                        {(complaint.reopen_count || 0) > 0 && (
                          <span className="meta-chip">
                            Reopened ×{complaint.reopen_count}
                          </span>
                        )}
                      </div>
                    </td>

                    <td data-label="Priority">
                      <div className="priority-stack">
                        <span className={`badge ${priorityClass}`}>
                          <IconPriority priority={complaint.priority} />
                          <span>{complaint.priority}</span>
                        </span>
                        <span className="cell-sub">
                          Score {complaint.priority_score || 27}/125
                        </span>
                      </div>
                    </td>

                    <td data-label="Status & SLA">
                      <div className="priority-stack">
                        <span className={`badge ${statusClass}`}>
                          <IconStatus status={complaint.status} />
                          <span>{complaint.status}</span>
                        </span>
                        <span className={`cell-sub ${sla.overdue ? "sla-overdue-text" : ""}`}>
                          <IconClock size={11} /> {sla.label}
                        </span>
                        {complaint.status !== "Resolved" && (sla.overdue || (sla.hoursLeft !== null && sla.hoursLeft <= 12)) && (
                          <span className="meta-chip sla-risk-chip">
                            {sla.overdue ? "SLA Breach Risk: Critical" : "At Risk (<12h)"}
                          </span>
                        )}
                        {complaint.cluster_id && (
                          <span className="meta-chip">
                            {complaint.cluster_id}{complaint.is_master_ticket ? " · Master" : ""}
                          </span>
                        )}
                      </div>
                    </td>

                    <td data-label="Assigned To">
                      <div className="student-cell">
                        <span>{complaint.assigned_to || "—"}</span>
                        <span className="cell-sub">{complaint.department || ""}</span>
                      </div>
                    </td>

                    <td className="cell-date" data-label="Submitted">
                      <div>{complaint.date_submitted || "—"}</div>
                      {complaint.resolution_date && (
                        <div className="cell-sub">Res: {complaint.resolution_date}</div>
                      )}
                    </td>

                    <td className="cell-actions" data-label="Actions">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => onUpvote(complaint.complaint_id)}
                          title="Upvote / report same issue"
                          aria-label={`Upvote ${complaint.complaint_id} · ${complaint.upvote_count || 1}`}
                        >
                          <IconThumbsUp size={13} />
                          <span>{complaint.upvote_count || 1}</span>
                        </button>

                        {canManage && complaint.status === "Pending" && (
                          <button
                            type="button"
                            className="btn btn-xs btn-progress"
                            onClick={() => onStartProgress(complaint)}
                          >
                            Start
                          </button>
                        )}

                        {canManage &&
                          (complaint.status === "In Progress" ||
                            complaint.status === "Escalated") && (
                            <button
                              type="button"
                              className="btn btn-xs btn-resolve"
                              onClick={() => onOpenResolve(complaint)}
                            >
                              Resolve
                            </button>
                          )}

                        {canManage && complaint.status === "In Progress" && (
                          <button
                            type="button"
                            className="btn btn-xs btn-escalate"
                            onClick={() => onEscalate(complaint)}
                            title="Escalate complaint"
                          >
                            Escalate
                          </button>
                        )}

                        <button
                          type="button"
                          className="icon-action-btn"
                          onClick={() => onViewDetails(complaint)}
                          aria-label={`View details for ${complaint.complaint_id}`}
                          title="View details, QR, attachments & comments"
                        >
                          <IconEye size={15} />
                        </button>

                        {canManage && (
                          <>
                            <button
                              type="button"
                              className="icon-action-btn"
                              onClick={() => onEdit(complaint)}
                              aria-label={`Edit ${complaint.complaint_id}`}
                              title="Edit complaint"
                            >
                              <IconEdit size={15} />
                            </button>

                            <button
                              type="button"
                              className="icon-action-btn icon-action-danger"
                              onClick={() => onRequestDelete(complaint)}
                              aria-label={`Delete ${complaint.complaint_id}`}
                              title="Delete complaint"
                            >
                              <IconTrash size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
