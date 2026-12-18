import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ComplaintTable } from "../../src/components/ComplaintTable.jsx";

const SAMPLE_COMPLAINTS = [
  {
    _id: "1",
    complaint_id: "C001",
    tracking_token: "TRK-11AA22",
    student_name: "Aarav Sharma",
    student_id: "STU-2026-014",
    reporter_role: "Student",
    category: "Hostel",
    campus_zone: "Hostel Block B",
    description: "Hot water geyser leaking in Block B bathroom",
    priority: "High",
    priority_score: 80,
    status: "Pending",
    assigned_to: "Hostel Manager",
    department: "Hostel & Residential",
    date_submitted: "2026-12-01",
    upvote_count: 3,
    cluster_id: "INC-001",
    is_master_ticket: true,
    sla_due_at: "2026-12-01T12:00:00.000Z",
    approval: { status: "Pending HOD Approval" },
    attachments: [{ originalName: "leak.png" }],
    comments: [{ message: "Please check soon" }],
    rating: 5,
    reopen_count: 1,
  },
  {
    _id: "2",
    complaint_id: "C002",
    student_name: "Anonymous Reporter #1024",
    student_id: "PROTECTED",
    is_anonymous: true,
    category: "IT & Wi-Fi",
    location: "Central Library",
    description: "Wi-Fi drops every 10 minutes",
    priority: "Medium",
    priority_score: 27,
    status: "In Progress",
    assigned_to: "IT Support Desk",
    date_submitted: "2026-12-02",
    resolution_date: "2026-12-03",
    upvote_count: 1,
  },
];

function renderTable(overrides = {}) {
  const props = {
    complaints: SAMPLE_COMPLAINTS,
    loading: false,
    sortConfig: { key: "complaint_id", direction: "ascending" },
    sortAnnouncement: "Sorted by ID ascending",
    onSort: vi.fn(),
    selectedIds: new Set(["C001"]),
    onToggleSelect: vi.fn(),
    onToggleSelectAll: vi.fn(),
    onViewDetails: vi.fn(),
    onEdit: vi.fn(),
    onStartProgress: vi.fn(),
    onEscalate: vi.fn(),
    onOpenResolve: vi.fn(),
    onRequestDelete: vi.fn(),
    onUpvote: vi.fn(),
    canManage: true,
    ...overrides,
  };
  return { ...render(<ComplaintTable {...props} />), props };
}

describe("ComplaintTable", () => {
  it("renders loading skeleton when loading is true", () => {
    renderTable({ loading: true });
    expect(screen.getByLabelText("Loading complaints")).toHaveAttribute("aria-busy", "true");
  });

  it("renders empty state when complaints list is empty", () => {
    renderTable({ complaints: [], selectedIds: new Set() });
    expect(screen.getByText("No matching complaints")).toBeInTheDocument();
    expect(screen.getByLabelText("Select all visible complaints")).toBeDisabled();
  });

  it("renders rows, metadata chips, sorting headers, selection, and staff actions", async () => {
    const user = userEvent.setup();
    const { props } = renderTable();

    expect(screen.getByText("TRK-11AA22")).toBeInTheDocument();
    expect(screen.getByText("INC-001 · Master")).toBeInTheDocument();
    expect(screen.getByText("SLA Breach Risk: Critical")).toBeInTheDocument();
    expect(screen.getByText("Pending HOD Approval")).toBeInTheDocument();
    expect(screen.getByText("5/5")).toBeInTheDocument();
    expect(screen.getByText("Reopened ×1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Priority" }));
    expect(props.onSort).toHaveBeenCalledWith("priority_score", "Priority");

    await user.click(screen.getByLabelText("Select all visible complaints"));
    expect(props.onToggleSelectAll).toHaveBeenCalledTimes(1);

    await user.click(screen.getByLabelText("Select complaint C002"));
    expect(props.onToggleSelect).toHaveBeenCalledWith("C002");

    await user.click(screen.getByRole("button", { name: "C001" }));
    expect(props.onViewDetails).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[0]);

    await user.click(screen.getByRole("button", { name: /Upvote C001/i }));
    expect(props.onUpvote).toHaveBeenCalledWith("C001");

    await user.click(screen.getByRole("button", { name: "Start" }));
    expect(props.onStartProgress).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[0]);

    await user.click(screen.getByRole("button", { name: "Resolve" }));
    expect(props.onOpenResolve).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[1]);

    await user.click(screen.getByRole("button", { name: "Escalate" }));
    expect(props.onEscalate).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[1]);

    await user.click(screen.getByRole("button", { name: "Edit C001" }));
    expect(props.onEdit).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[0]);

    await user.click(screen.getByRole("button", { name: "Delete C001" }));
    expect(props.onRequestDelete).toHaveBeenCalledWith(SAMPLE_COMPLAINTS[0]);
  });

  it("hides management buttons when canManage is false", () => {
    renderTable({ canManage: false });
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resolve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit C001" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete C001" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View details for C001" })).toBeInTheDocument();
  });
});
