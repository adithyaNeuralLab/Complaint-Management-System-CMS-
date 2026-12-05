import {
  IconEdit,
  IconEye,
  IconMessage,
  IconPriority,
  IconSortArrow,
  IconStar,
  IconStatus,
  IconTrash,
} from "./Icons.jsx";

const COLUMNS = [
  { key: "complaint_id", label: "ID", sortable: true },
  { key: "student_name", label: "Student", sortable: true },
  { key: "category", label: "Category", sortable: true },
  { key: "description", label: "Description", sortable: false },
  { key: "priority", label: "Priority", sortable: true },
  { key: "status", label: "Status", sortable: true },
  { key: "assigned_to", label: "Assigned To", sortable: true },
  { key: "date_submitted", label: "Submitted", sortable: true },
  { key: "resolution_date", label: "Resolved", sortable: true },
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
                <td colSpan={11} className="empty-table-cell">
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
                const priorityClass = `badge-priority-${complaint.priority.toLowerCase()}`;
                const statusSlug = complaint.status.toLowerCase().replace(/\s+/g, "-");
                const statusClass = `badge-status-${statusSlug}`;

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
                    </th>

                    <td data-label="Student">
                      <div className="student-cell">
                        <span className="student-name">{complaint.student_name}</span>
                        {complaint.student_id && (
                          <span className="cell-sub">{complaint.student_id}</span>
                        )}
                      </div>
                    </td>

                    <td data-label="Category">
                      <div className="category-cell">
                        <span className="category-pill">{complaint.category}</span>
                        {complaint.location && (
                          <span className="cell-sub">{complaint.location}</span>
                        )}
                      </div>
                    </td>

                    <td className="cell-description" data-label="Description">
                      <p className="description-clamp" title={complaint.description}>
                        {complaint.description}
                      </p>
                      {(complaint.feedback || commentCount > 0 || complaint.rating) && (
                        <div className="description-meta">
                          {complaint.feedback && (
                            <span className="meta-chip" title={complaint.feedback}>
                              Note: {complaint.feedback}
                            </span>
                          )}
                          {commentCount > 0 && (
                            <span className="meta-chip">
                              <IconMessage size={12} />
                              <span>{commentCount}</span>
                            </span>
                          )}
                          {complaint.rating && (
                            <span className="meta-chip meta-chip-star">
                              <IconStar filled size={12} />
                              <span>{complaint.rating}/5</span>
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td data-label="Priority">
                      <span className={`badge ${priorityClass}`}>
                        <IconPriority priority={complaint.priority} />
                        <span>{complaint.priority}</span>
                      </span>
                    </td>

                    <td data-label="Status">
                      <span className={`badge ${statusClass}`}>
                        <IconStatus status={complaint.status} />
                        <span>{complaint.status}</span>
                      </span>
                    </td>

                    <td data-label="Assigned To">
                      {complaint.assigned_to || "—"}
                    </td>

                    <td className="cell-date" data-label="Submitted">
                      {complaint.date_submitted || "—"}
                    </td>

                    <td className="cell-date" data-label="Resolved">
                      {complaint.resolution_date || "—"}
                    </td>

                    <td className="cell-actions" data-label="Actions">
                      <div className="row-actions">
                        {complaint.status === "Pending" && (
                          <button
                            type="button"
                            className="btn btn-xs btn-progress"
                            onClick={() => onStartProgress(complaint)}
                          >
                            Start
                          </button>
                        )}

                        {(complaint.status === "In Progress" ||
                          complaint.status === "Escalated") && (
                          <button
                            type="button"
                            className="btn btn-xs btn-resolve"
                            onClick={() => onOpenResolve(complaint)}
                          >
                            Resolve
                          </button>
                        )}

                        {complaint.status === "In Progress" && (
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
                          title="View details & comments"
                        >
                          <IconEye size={15} />
                        </button>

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
