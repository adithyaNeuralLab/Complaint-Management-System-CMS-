import { useId } from "react";
import { CATEGORIES, PRIORITIES, STATUSES } from "../constants/complaints.js";
import {
  IconClose,
  IconDownload,
  IconRefresh,
  IconSearch,
  IconTrash,
} from "./Icons.jsx";

export function FilterToolbar({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusChange,
  priorityFilter,
  onPriorityChange,
  categoryFilter,
  onCategoryChange,
  onClearFilters,
  onRefresh,
  onExportCsv,
  onExportJson,
  totalCount,
  filteredCount,
  selectedCount,
  onBulkStatus,
  onBulkDelete,
  onClearSelection,
  refreshing,
}) {
  const searchId = useId();
  const statusId = useId();
  const priorityId = useId();
  const categoryId = useId();

  const hasFilters =
    searchQuery.trim() !== "" ||
    statusFilter !== "All" ||
    priorityFilter !== "All" ||
    categoryFilter !== "All";

  return (
    <div className="toolbar-stack">
      <search className="filter-toolbar" aria-label="Search and filter complaints">
        <div className="search-field-wrap">
          <label htmlFor={searchId} className="visually-hidden">
            Search complaints
          </label>
          <span className="search-icon-prefix">
            <IconSearch size={16} />
          </span>
          <input
            id={searchId}
            type="search"
            className="search-input"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by ID, student, description, assignee, location..."
            autocorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => onSearchChange("")}
              aria-label="Clear search query"
            >
              <IconClose size={14} />
            </button>
          )}
        </div>

        <div className="filter-controls">
          <div className="filter-select-group">
            <label htmlFor={statusId} className="filter-label">
              Status
            </label>
            <select
              id={statusId}
              className="filter-select"
              value={statusFilter}
              onChange={(e) => onStatusChange(e.target.value)}
            >
              <option value="All">All Statuses</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-select-group">
            <label htmlFor={priorityId} className="filter-label">
              Priority
            </label>
            <select
              id={priorityId}
              className="filter-select"
              value={priorityFilter}
              onChange={(e) => onPriorityChange(e.target.value)}
            >
              <option value="All">All Priorities</option>
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-select-group">
            <label htmlFor={categoryId} className="filter-label">
              Category
            </label>
            <select
              id={categoryId}
              className="filter-select"
              value={categoryFilter}
              onChange={(e) => onCategoryChange(e.target.value)}
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="toolbar-actions">
          {hasFilters && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClearFilters}
            >
              Reset
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-icon-label"
            onClick={onRefresh}
            disabled={refreshing}
            title="Refresh complaints"
          >
            <IconRefresh size={15} />
            <span>{refreshing ? "Syncing..." : "Refresh"}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon-label"
            onClick={onExportCsv}
            disabled={filteredCount === 0}
            title="Export filtered complaints to CSV"
          >
            <IconDownload size={15} />
            <span>CSV</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon-label"
            onClick={onExportJson}
            disabled={filteredCount === 0}
            title="Export filtered complaints to JSON"
          >
            <IconDownload size={15} />
            <span>JSON</span>
          </button>
        </div>
      </search>

      <div className="toolbar-meta-row">
        <p className="results-summary">
          Showing <strong>{filteredCount}</strong> of <strong>{totalCount}</strong>{" "}
          complaint{totalCount === 1 ? "" : "s"}
          {hasFilters ? " (filtered)" : ""}
        </p>

        {selectedCount > 0 && (
          <div className="bulk-actions-bar" role="region" aria-label="Bulk actions">
            <span className="bulk-count">
              {selectedCount} selected
            </span>
            <button
              type="button"
              className="btn btn-xs btn-progress"
              onClick={() => onBulkStatus("In Progress")}
            >
              Start Progress
            </button>
            <button
              type="button"
              className="btn btn-xs btn-escalate"
              onClick={() => onBulkStatus("Escalated")}
            >
              Escalate
            </button>
            <button
              type="button"
              className="btn btn-xs btn-resolve"
              onClick={() => onBulkStatus("Resolved")}
            >
              Mark Resolved
            </button>
            <button
              type="button"
              className="btn btn-xs btn-danger btn-icon-label"
              onClick={onBulkDelete}
            >
              <IconTrash size={13} />
              <span>Delete</span>
            </button>
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={onClearSelection}
            >
              Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
