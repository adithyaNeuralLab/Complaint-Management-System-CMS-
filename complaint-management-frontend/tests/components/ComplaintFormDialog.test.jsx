import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComplaintFormDialog } from "../../src/components/ComplaintFormDialog.jsx";
import { DEMO_COMPLAINTS, DEMO_KB_ARTICLES } from "../../src/constants/complaints.js";
import { governanceApi } from "../../src/services/apiClient.js";

afterEach(() => {
  vi.restoreAllMocks();
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
});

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
    expect(screen.getByText(/Similar Open Complaints Detected/i)).toBeInTheDocument();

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
      })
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
      expect.objectContaining({ student_name: "Aarav Sharma" })
    );
  });

  it("supports voice dictation (unsupported, transcript capture, and microphone error)", async () => {
    const user = userEvent.setup();
    renderFormDialog();

    // 1. Browser without SpeechRecognition
    await user.click(screen.getByRole("button", { name: "Voice Dictate" }));
    expect(
      screen.getByText(/Browser Speech-to-Text unavailable here/i)
    ).toBeInTheDocument();

    // 2. Mock successful speech transcript capture
    class MockSpeechRecognitionSuccess {
      start() {
        this.onstart?.();
        this.onresult?.({
          results: [[{ transcript: "Wi-Fi router broken in Central Library second floor" }]],
        });
        this.onend?.();
      }
    }
    window.SpeechRecognition = MockSpeechRecognitionSuccess;

    await user.click(screen.getByRole("button", { name: "Voice Dictate" }));
    expect(screen.getByLabelText(/Complaint Description/i)).toHaveValue(
      "Wi-Fi router broken in Central Library second floor"
    );
    expect(await screen.findByText(/AI NLP Suggestion/i)).toBeInTheDocument();

    // 3. Mock microphone permission failure
    class MockSpeechRecognitionError {
      start() {
        this.onstart?.();
        this.onerror?.();
      }
    }
    window.SpeechRecognition = MockSpeechRecognitionError;

    await user.click(screen.getByRole("button", { name: "Voice Dictate" }));
    expect(
      screen.getByText(/Microphone capture failed or permission denied/i)
    ).toBeInTheDocument();
  });

  it("handles live API mode (classify, duplicates, upload, inspectMedia, fallback, and removal)", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes("/api/ai/classify")) {
        return {
          ok: true,
          json: async () => ({
            suggestedCategory: "IT",
            suggestedDepartment: "IT Services",
            suggestedZone: "Central Library",
            suggestedAssignee: "Rajesh Menon",
            urgency: 4,
            severity: 4,
            impact: 4,
            priority: "High",
            priority_score: 64,
            confidence: 92,
            keywords: ["wifi", "library"],
            sentiment: { label: "Frustrated", frustrationLevel: 72 },
          }),
        };
      }
      if (target.includes("/api/complaints/check-duplicates")) {
        return {
          ok: true,
          json: async () => ({
            matches: [
              {
                complaint_id: "C002",
                similarity: 84,
                status: "Pending",
                description: "Campus Wi-Fi disconnects frequently in Central Library 2nd floor",
                upvote_count: 5,
              },
            ],
          }),
        };
      }
      if (target.includes("/api/upload")) {
        return {
          ok: true,
          json: async () => ({
            files: [
              {
                filename: "router.png",
                originalName: "router.png",
                mimeType: "image/png",
                size: 4096,
                url: "/uploads/router.png",
              },
            ],
          }),
        };
      }
      return { ok: false, json: async () => ({ message: "Unexpected" }) };
    });

    const inspectSpy = vi.spyOn(governanceApi, "inspectMedia").mockResolvedValue({
      findings: [
        {
          defectType: "Network Hardware",
          confidence: 91,
          recommendedAction: "Inspect switch port",
        },
      ],
    });

    renderFormDialog({ demoMode: false });

    const desc = screen.getByLabelText(/Complaint Description/i);
    await user.type(desc, "Wi-Fi disconnects continuously in Central Library reading hall");
    await user.tab(); // triggers onBlur -> runIntelligenceChecks in live mode

    expect(await screen.findByText(/92% confidence/i)).toBeInTheDocument();
    expect(screen.getByText(/Similar Open Complaints Detected/i)).toBeInTheDocument();

    // Upload file in live mode & scan with governanceApi.inspectMedia
    const fileInput = screen.getByLabelText(/Evidence & Attachments/i);
    await user.upload(fileInput, new File(["img"], "router.png", { type: "image/png" }));
    expect(await screen.findByText(/router\.png/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Run AI Image \/ Video Defect Scan/i }));
    await waitFor(() => {
      expect(inspectSpy).toHaveBeenCalled();
      expect(screen.getByText(/Network Hardware/i)).toBeInTheDocument();
    });

    // Remove uploaded attachment chip
    await user.click(screen.getByRole("button", { name: "Remove router.png" }));
    expect(screen.queryByText(/router\.png/i)).not.toBeInTheDocument();

    // Failed upload error handling
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: "File exceeds max size" }),
    });
    await user.upload(fileInput, new File(["big"], "oversize.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("File exceeds max size")).toBeInTheDocument();

    // Network fallback for runIntelligenceChecks when fetch throws
    fetchSpy.mockRejectedValueOnce(new Error("Offline"));
    await user.click(screen.getByRole("button", { name: /Analyze with AI/i }));
    expect(await screen.findByText(/AI NLP Suggestion/i)).toBeInTheDocument();
  });

  it("handles fields, QR presets, sliders, confidential/parent flags, KB self-solved, blur validation, and modal close", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderFormDialog();

    // Validation edge cases (< 2 char name, < 10 char description) + error clearing on edit
    const nameInput = screen.getByLabelText(/Reporter Name/i);
    await user.type(nameInput, "A");
    await user.tab();
    expect(screen.getByText("Enter at least 2 characters.")).toBeInTheDocument();
    await user.type(nameInput, "arav");
    expect(screen.queryByText("Enter at least 2 characters.")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Student \/ Staff ID/i), "STU-2026-044");
    await user.type(screen.getByLabelText(/Mobile \/ WhatsApp/i), "+91-98450-12345");

    const descInput = screen.getByLabelText(/Complaint Description/i);
    await user.type(descInput, "Short");
    await user.tab();
    expect(screen.getByText(/Provide at least 10 characters/i)).toBeInTheDocument();

    await user.clear(descInput);
    await user.type(descInput, "Hostel Block B hot water geyser and wifi outage issue");
    await user.click(screen.getByRole("button", { name: /Analyze with AI/i }));

    // Trigger KB self-solved callback
    const selfSolvedBtns = await screen.findAllByRole("button", { name: "Solved my issue" });
    await user.click(selfSolvedBtns[0]);
    expect(props.onSelfSolved).toHaveBeenCalled();

    // Toggle Confidential & Parent Consent & Auto-balance checkboxes
    await user.click(screen.getByLabelText(/Confidential Workflow/i));
    await user.click(screen.getByLabelText(/Allow Parent\/Guardian Consent Code/i));
    await user.click(screen.getByLabelText(/Auto-balance to least-loaded/i));

    // Change Category, Campus Zone, Location, QR preset, Assigned Handler, and Matrix sliders
    await user.selectOptions(screen.getByLabelText("Category"), "IT & Wi-Fi");
    await user.selectOptions(screen.getByLabelText(/Campus Zone/i), "Central Library");
    await user.type(screen.getByLabelText(/Specific Room \/ QR Facility Tag/i), "Floor 2");
    await user.selectOptions(
      screen.getByLabelText("Quick-fill from campus QR checkpoint"),
      "QR-LIB02"
    );
    await user.selectOptions(
      screen.getByLabelText("Assigned Handler"),
      "Suresh Babu (IT Support Desk)"
    );

    const sliders = screen.getAllByRole("slider");
    fireEvent.change(sliders[0], { target: { value: "5" } });
    fireEvent.change(sliders[1], { target: { value: "4" } });
    fireEvent.change(sliders[2], { target: { value: "5" } });

    // Submit with confidential + parent consent flags
    await user.click(screen.getByRole("button", { name: "Submit Complaint" }));
    expect(props.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        is_confidential: true,
        parent_consent_enabled: true,
        urgency: 5,
        severity: 4,
        impact: 5,
      })
    );

    // Exercise ModalDialog close lifecycle & native dialog close event
    const dialogEl = document.querySelector("dialog");
    fireEvent(dialogEl, new Event("close"));
    expect(props.onClose).toHaveBeenCalled();

    rerender(<ComplaintFormDialog {...props} open={false} />);
  });
});
