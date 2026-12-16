import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ComplaintFormDialog } from "../../src/components/ComplaintFormDialog.jsx";
import { DEMO_COMPLAINTS, DEMO_KB_ARTICLES } from "../../src/constants/complaints.js";

function renderFormDialog(overrides = {}) {
  const props = {
    open: true,
    initialComplaint: null,
    currentUser: null,
    complaints: DEMO_COMPLAINTS,
    kbArticles: DEMO_KB_ARTICLES,
    demoMode: true,
    submitting: false,
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    onSaveOfflineDraft: vi.fn(),
    onUpvoteDuplicate: vi.fn(),
    onSelfSolved: vi.fn(),
    ...overrides,
  };
  return { ...render(<ComplaintFormDialog {...props} />), props };
}

describe("ComplaintFormDialog", () => {
  it("validates required reporter name, email format, and minimum description length", async () => {
    const user = userEvent.setup();
    const { props } = renderFormDialog();

    await user.type(screen.getByLabelText(/Campus Email/i), "bad-email");
    await user.click(screen.getByRole("button", { name: "Submit Complaint" }));

    expect(await screen.findByText("Reporter name is required.")).toBeInTheDocument();
    expect(screen.getByText(/Enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText("Please describe the complaint.")).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("runs AI NLP classification, KB deflection, duplicate detection, and submits a valid complaint", async () => {
    const user = userEvent.setup();
    const { props } = renderFormDialog();

    await user.type(screen.getByLabelText(/Reporter Name/i), "Aarav Sharma");
    await user.type(screen.getByLabelText(/Campus Email/i), "student@campus.edu");
    await user.type(
      screen.getByLabelText(/Complaint Description/i),
      "Hot water geyser has not been heating and bathroom exhaust fan rattling in Hostel Block B"
    );

    await user.click(screen.getByRole("button", { name: /Analyze with AI/i }));
    expect(await screen.findByText(/AI NLP Suggestion/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Apply Suggestion" }));

    // KB deflection and duplicate warning should both appear
    expect(screen.getByText(/Suggested Self-Service Solutions/i)).toBeInTheDocument();
    expect(screen.getByText(/Similar Active Complaint/i)).toBeInTheDocument();

    // Upvote duplicate button
    await user.click(screen.getAllByRole("button", { name: /Me Too/i })[0]);
    expect(props.onUpvoteDuplicate).toHaveBeenCalledWith("C001");

    // Submit complaint
    await user.click(screen.getByRole("button", { name: "Submit Complaint" }));
    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        student_name: "Aarav Sharma",
        student_email: "student@campus.edu",
        category: "Hostel",
      }),
      null
    );
  });

  it("supports anonymous toggle, offline draft saving, and demo file upload + AI defect scan", async () => {
    const user = userEvent.setup();
    const { props } = renderFormDialog();

    await user.click(screen.getByLabelText(/Submit Anonymously/i));
    expect(screen.queryByLabelText(/Reporter Name/i)).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/Complaint Description/i),
      "Water pipe leaking near ground floor corridor washroom"
    );

    // Upload mock image file in demo mode and run AI defect scan
    const fileInput = screen.getByLabelText(/Evidence & Attachments/i);
    const mockFile = new File(["mock-image-bytes"], "water_pipe_leak.png", { type: "image/png" });
    await user.upload(fileInput, mockFile);

    const scanBtn = await screen.findByRole("button", { name: /Run AI Image \/ Video Defect Scan/i });
    await user.click(scanBtn);
    await waitFor(() => {
      expect(screen.getByText(/AI Visual Inspection:/i)).toBeInTheDocument();
    });

    // Save offline draft
    await user.click(screen.getByRole("button", { name: "Save Offline Draft" }));
    expect(props.onSaveOfflineDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        is_anonymous: true,
        description: "Water pipe leaking near ground floor corridor washroom",
      })
    );
    expect(props.onClose).toHaveBeenCalled();
  });

  it("renders edit mode cleanly with initial complaint values and hides Save Offline Draft", async () => {
    const user = userEvent.setup();
    const initialComplaint = {
      complaint_id: "C001",
      student_name: "Aarav Sharma",
      student_email: "student@campus.edu",
      category: "Hostel",
      campus_zone: "Hostel Block B",
      location: "Room 204",
      urgency: 4,
      severity: 4,
      impact: 3,
      description: "Hot water geyser leaking in Hostel Block B",
    };
    const { props } = renderFormDialog({ initialComplaint });

    expect(screen.getByText("Edit Complaint C001")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save Offline Draft" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ student_name: "Aarav Sharma" }),
      "C001"
    );
  });
});
