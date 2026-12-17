import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminConsole } from "../../src/components/AdminConsole.jsx";
import { DetailDialog } from "../../src/components/DetailDialog.jsx";
import { DEMO_COMPLAINTS, DEMO_CONFIG, DEMO_USERS } from "../../src/constants/complaints.js";
import { governanceApi } from "../../src/services/apiClient.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Officer Suggest Reply & Admin Allow External AI Controls", () => {
  it("shows Suggest Reply button for officers, drafts editable policy-aligned reply, and hides it for students", async () => {
    const user = userEvent.setup();
    const onAddComment = vi.fn().mockResolvedValue({});
    const onToast = vi.fn();

    vi.spyOn(governanceApi, "suggestReply").mockResolvedValue({
      suggestedReply:
        "Dear Aarav, our Hostel team is inspecting your geyser under our 24-hour SLA [POL-SLA-001].",
      citations: [{ sourceId: "POL-SLA-001", title: "Campus Grievance SLA Policy" }],
    });

    const { rerender } = render(
      <DetailDialog
        open
        complaint={DEMO_COMPLAINTS[0]}
        currentUser={{ name: "Vikram Menon", role: "Department Coordinator" }}
        demoMode={false}
        accessToken="coord-jwt"
        onClose={vi.fn()}
        onUpdateFields={vi.fn()}
        onOpenResolve={vi.fn()}
        onAddComment={onAddComment}
        onSubmitSurvey={vi.fn()}
        onReopen={vi.fn()}
        onUpvote={vi.fn()}
        onApprovalAction={vi.fn()}
        onReplaceComplaint={vi.fn()}
        onToast={onToast}
      />
    );

    const toneSelect = screen.getByLabelText("Suggested reply tone");
    await user.selectOptions(toneSelect, "formal");
    await user.click(screen.getByRole("button", { name: "Suggest Reply" }));

    const commentBox = screen.getByLabelText("Comment");
    await waitFor(() => {
      expect(commentBox).toHaveValue(
        "Dear Aarav, our Hostel team is inspecting your geyser under our 24-hour SLA [POL-SLA-001]."
      );
    });
    expect(
      screen.getByText("[POL-SLA-001] Campus Grievance SLA Policy")
    ).toBeInTheDocument();

    // Officer edits the draft before posting
    await user.type(commentBox, " Technician arrives at 3 PM.");
    await user.click(screen.getByRole("button", { name: "Post" }));

    await waitFor(() => {
      expect(onAddComment).toHaveBeenCalledWith(
        "C001",
        expect.objectContaining({
          message:
            "Dear Aarav, our Hostel team is inspecting your geyser under our 24-hour SLA [POL-SLA-001]. Technician arrives at 3 PM.",
        })
      );
    });

    // Student role must NOT see Suggest Reply
    rerender(
      <DetailDialog
        open
        complaint={DEMO_COMPLAINTS[0]}
        currentUser={{ name: "Aarav Sharma", role: "Student" }}
        demoMode={false}
        accessToken="student-jwt"
        onClose={vi.fn()}
        onUpdateFields={vi.fn()}
        onOpenResolve={vi.fn()}
        onAddComment={onAddComment}
        onSubmitSurvey={vi.fn()}
        onReopen={vi.fn()}
        onUpvote={vi.fn()}
        onApprovalAction={vi.fn()}
        onReplaceComplaint={vi.fn()}
        onToast={onToast}
      />
    );
    expect(screen.queryByRole("button", { name: "Suggest Reply" })).not.toBeInTheDocument();
  });

  it("allows admins to toggle Allow external AI in config and trigger RAG re-indexing", async () => {
    const user = userEvent.setup();
    const onSaveConfig = vi.fn();
    const onToast = vi.fn();
    vi.spyOn(governanceApi, "reindexRag").mockResolvedValue({
      success: true,
      totalDocuments: 12,
      vectorMode: "local",
    });

    render(
      <AdminConsole
        config={DEMO_CONFIG}
        users={DEMO_USERS}
        auditLogs={[]}
        complaints={DEMO_COMPLAINTS}
        currentUser={{ name: "Adithya M", role: "Administrator" }}
        demoMode={false}
        accessToken="admin-jwt"
        onSaveConfig={onSaveConfig}
        onToggleUserAvailability={vi.fn()}
        onChangeUserRole={vi.fn()}
        onRunScheduledReport={vi.fn()}
        onArchiveOld={vi.fn()}
        onExportBackup={vi.fn()}
        onRestoreBackup={vi.fn()}
        onSyncErp={vi.fn()}
        onToast={onToast}
      />
    );

    const externalAiCheckbox = screen.getByLabelText("Allow external AI");
    expect(externalAiCheckbox).not.toBeChecked();
    await user.click(externalAiCheckbox);
    expect(externalAiCheckbox).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save Configuration" }));
    expect(onSaveConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        aiSettings: expect.objectContaining({
          allowExternalAi: true,
          piiMaskingEnabled: true,
          ragEnabled: true,
        }),
      })
    );

    await user.click(screen.getByRole("button", { name: "Re-index RAG Knowledge" }));
    await waitFor(() => {
      expect(onToast).toHaveBeenCalledWith(
        expect.stringContaining("Re-indexed 12 RAG vector documents"),
        "success"
      );
    });
  });
});
