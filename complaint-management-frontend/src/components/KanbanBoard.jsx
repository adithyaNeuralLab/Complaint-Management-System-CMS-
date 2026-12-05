import { STATUSES } from "../constants/complaints.js";
import { IconMessage, IconPriority, IconStatus } from "./Icons.jsx";

export function KanbanBoard({
  complaints,
  onViewDetails,
  onStartProgress,
  onEscalate,
  onOpenResolve,
}) {
  return (
    <section aria-label="Complaint workflow board" className="kanban-board">
      {STATUSES.map((status) => {
        const columnItems = complaints.filter((c) => c.status === status);
        const statusSlug = status.toLowerCase().replace(/\s+/g, "-");

        return (
          <div key={status} className={`kanban-column kanban-col-${statusSlug}`}>
            <header className="kanban-col-header">
              <div className="kanban-col-title">
                <IconStatus status={status} size={15} />
                <h2>{status}</h2>
              </div>
              <span className="kanban-count">{columnItems.length}</span>
            </header>

            <div className="kanban-cards">
              {columnItems.length === 0 ? (
                <p className="kanban-empty">No {status.toLowerCase()} complaints</p>
              ) : (
                columnItems.map((complaint) => {
                  const priorityClass = `badge-priority-${complaint.priority.toLowerCase()}`;
                  return (
                    <article key={complaint.complaint_id} className="kanban-card">
                      <div className="kanban-card-top">
                        <button
                          type="button"
                          className="id-link-btn"
                          onClick={() => onViewDetails(complaint)}
                        >
                          {complaint.complaint_id}
                        </button>
                        <span className={`badge ${priorityClass}`}>
                          <IconPriority priority={complaint.priority} />
                          <span>{complaint.priority}</span>
                        </span>
                      </div>

                      <h3 className="kanban-card-student">
                        {complaint.student_name}
                      </h3>
                      <p className="kanban-card-desc">{complaint.description}</p>

                      <div className="kanban-card-meta">
                        <span className="category-pill">{complaint.category}</span>
                        <span className="cell-sub">{complaint.assigned_to || "Unassigned"}</span>
                      </div>

                      <div className="kanban-card-footer">
                        <span className="cell-sub">
                          {complaint.date_submitted}
                          {complaint.comments?.length > 0 && (
                            <>
                              {" · "}
                              <IconMessage size={11} /> {complaint.comments.length}
                            </>
                          )}
                        </span>

                        <div className="kanban-card-actions">
                          {status === "Pending" && (
                            <button
                              type="button"
                              className="btn btn-xs btn-progress"
                              onClick={() => onStartProgress(complaint)}
                            >
                              Start
                            </button>
                          )}
                          {(status === "In Progress" || status === "Escalated") && (
                            <button
                              type="button"
                              className="btn btn-xs btn-resolve"
                              onClick={() => onOpenResolve(complaint)}
                            >
                              Resolve
                            </button>
                          )}
                          {status === "In Progress" && (
                            <button
                              type="button"
                              className="btn btn-xs btn-escalate"
                              onClick={() => onEscalate(complaint)}
                            >
                              Escalate
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
