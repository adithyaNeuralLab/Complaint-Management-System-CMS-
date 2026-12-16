import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FilterToolbar } from "../../src/components/FilterToolbar.jsx";

function renderToolbar(overrides = {}) {
  const props = {
    searchQuery: "",
    onSearchChange: vi.fn(),
    statusFilter: "All",
    onStatusChange: vi.fn(),
    priorityFilter: "All",
    onPriorityChange: vi.fn(),
    categoryFilter: "All",
    onCategoryChange: vi.fn(),
    onClearFilters: vi.fn(),
    onRefresh: vi.fn(),
    onExportCsv: vi.fn(),
    onExportJson: vi.fn(),
    totalCount: 5,
    filteredCount: 5,
    selectedCount: 0,
    onBulkStatus: vi.fn(),
    onBulkDelete: vi.fn(),
    onClearSelection: vi.fn(),
    refreshing: false,
    ...overrides,
  };
  return { ...render(<FilterToolbar {...props} />), props };
}

describe("FilterToolbar", () => {
  it("handles search input, select filters, refresh, and export actions", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar();

    await user.type(screen.getByLabelText("Search complaints"), "Wi-Fi");
    expect(props.onSearchChange).toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText("Status"), "Pending");
    expect(props.onStatusChange).toHaveBeenCalledWith("Pending");

    await user.selectOptions(screen.getByLabelText("Priority"), "High");
    expect(props.onPriorityChange).toHaveBeenCalledWith("High");

    await user.selectOptions(screen.getByLabelText("Category"), "Hostel");
    expect(props.onCategoryChange).toHaveBeenCalledWith("Hostel");

    await user.click(screen.getByRole("button", { name: /refresh/i }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /csv/i }));
    expect(props.onExportCsv).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /json/i }));
    expect(props.onExportJson).toHaveBeenCalledTimes(1);
  });

  it("shows clear-search, Reset filter button, and disables export when zero results", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({
      searchQuery: "geyser",
      statusFilter: "Pending",
      filteredCount: 0,
      totalCount: 1,
      refreshing: true,
    });

    expect(screen.getByText(/\(filtered\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /syncing/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /csv/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /json/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Clear search query" }));
    expect(props.onSearchChange).toHaveBeenCalledWith("");

    await user.click(screen.getByRole("button", { name: "Reset" }));
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("renders bulk action bar and triggers status, delete, and clear callbacks", async () => {
    const user = userEvent.setup();
    const { props } = renderToolbar({ selectedCount: 2 });

    expect(screen.getByText("2 selected")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Start Progress" }));
    expect(props.onBulkStatus).toHaveBeenCalledWith("In Progress");

    await user.click(screen.getByRole("button", { name: "Escalate" }));
    expect(props.onBulkStatus).toHaveBeenCalledWith("Escalated");

    await user.click(screen.getByRole("button", { name: "Mark Resolved" }));
    expect(props.onBulkStatus).toHaveBeenCalledWith("Resolved");

    await user.click(screen.getByRole("button", { name: /delete/i }));
    expect(props.onBulkDelete).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(props.onClearSelection).toHaveBeenCalledTimes(1);
  });
});
