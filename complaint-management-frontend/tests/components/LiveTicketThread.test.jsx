import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveTicketThread } from "../../src/components/LiveTicketThread.jsx";
import { renderSafeMarkdownHtml } from "../../src/utils/markdown.js";

const sampleComplaint = {
  complaint_id: "C001",
  student_name: "Aarav Sharma",
  location: "Hostel Block B",
  version: 2,
  watchers: [],
  thread_read_receipts: [{ userId: "u-stu", name: "Aarav Sharma", role: "Student", lastReadAt: "2026-12-20T09:00:00Z" }],
  comments: [
    {
      _id: "c-101",
      author: "Vikram Menon",
      role: "Department Coordinator",
      message: "Checked **valve** with @hod and uploaded evidence.",
      visibility: "internal",
      attachments: [
        {
          filename: "leak.png",
          originalName: "leak.png",
          mimeType: "image/png",
          size: 4096,
          url: "https://cdn.campus.edu/leak.png",
        },
      ],
      reactions: [{ emoji: "👍", users: [{ userId: "u-1", name: "Vikram Menon" }] }],
      edit_history: [
        {
          previousMessage: "Initial draft note",
          editedBy: "Vikram Menon",
          editedAt: "2026-12-20T08:50:00Z",
        },
      ],
      edited_at: "2026-12-20T08:55:00Z",
      created_at: "2026-12-20T08:45:00Z",
    },
  ],
};

describe("LiveTicketThread & Sanitized Markdown", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders safe Markdown and neutralizes XSS HTML and javascript: links", () => {
    const html = renderSafeMarkdownHtml(
      '**Bold** *italic* `code` @hod [Safe](https://campus.edu) [Bad](javascript:alert(1)) <script>alert(1)</script>'
    );
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('class="mention-chip">@hod</span>');
    expect(html).toContain('href="https://campus.edu"');
    expect(html).not.toContain("href=\"javascript:");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("displays presence, typing indicator, internal notes, inline image preview, reactions, edit history, @mentions, /closing canned responses & watchers", async () => {
    const onAddComment = vi.fn().mockResolvedValue(undefined);
    const onReplaceComplaint = vi.fn();
    const onToast = vi.fn();

    render(
      <LiveTicketThread
        complaint={sampleComplaint}
        currentUser={{ id: "u-1", name: "Vikram Menon", email: "coord@campus.edu", role: "Department Coordinator" }}
        accessToken=""
        demoMode={true}
        canManage={true}
        onAddComment={onAddComment}
        onReplaceComplaint={onReplaceComplaint}
        onToast={onToast}
        replyTone="empathetic"
        onChangeReplyTone={vi.fn()}
        onSuggestReply={vi.fn()}
        replyCitations={[]}
        initialViewers={[
          { userId: "u-1", name: "Vikram Menon", role: "Department Coordinator" },
          { userId: "u-2", name: "Prof. Kulkarni", role: "HOD" },
          { userId: "u-3", name: "Aarav Sharma", role: "Student" },
        ]}
        initialTypingUsers={[{ userId: "u-2", name: "Prof. Kulkarni", role: "HOD" }]}
      />
    );

    // Presence ("3 people viewing"), typing indicator, read receipts, internal badge & inline image
    expect(screen.getByText("3 people viewing")).toBeInTheDocument();
    expect(screen.getByText(/Prof\. Kulkarni is typing/i)).toBeInTheDocument();
    expect(screen.getByText(/Seen by Aarav Sharma/i)).toBeInTheDocument();
    expect(screen.getByText("Internal Staff Note")).toBeInTheDocument();
    expect(screen.getByAltText("leak.png")).toBeInTheDocument();

    // Open revision history drawer
    fireEvent.click(screen.getByRole("button", { name: "History (1)" }));
    expect(screen.getByText("Initial draft note")).toBeInTheDocument();

    // Follow ticket & change watcher notification rule
    fireEvent.click(screen.getByRole("button", { name: /Follow Ticket/i }));
    await waitFor(() =>
      expect(screen.getByLabelText("Watcher notification rule")).toBeInTheDocument()
    );
    fireEvent.change(screen.getByLabelText("Watcher notification rule"), {
      target: { value: "status_only" },
    });

    // @mention autocomplete
    const composer = screen.getByLabelText("Comment");
    fireEvent.change(composer, { target: { value: "Looping in @ho" } });
    const hodOption = screen.getByRole("option", { name: /@hod/i });
    fireEvent.click(hodOption);
    expect(composer.value).toContain("@hod ");

    // /closing slash-command canned response
    fireEvent.change(composer, { target: { value: "/closing" } });
    const closingOption = screen.getByRole("option", { name: /\/closing/i });
    fireEvent.click(closingOption);
    expect(composer.value).toContain("C001");
    expect(composer.value).toContain("Aarav Sharma");

    // Toggle Internal Note & post optimistically
    fireEvent.click(screen.getByRole("button", { name: "Internal Note" }));
    fireEvent.click(screen.getByRole("button", { name: "Post Note" }));
    await waitFor(() =>
      expect(onAddComment).toHaveBeenCalledWith(
        "C001",
        expect.objectContaining({ visibility: "internal" })
      )
    );

    // Optimistic emoji reaction toggle
    fireEvent.click(screen.getByLabelText("React with ✅"));
    expect(onReplaceComplaint).toHaveBeenCalled();
  });
});
