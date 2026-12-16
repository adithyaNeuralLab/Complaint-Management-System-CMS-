import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChatbotWidget } from "../../src/components/ChatbotWidget.jsx";
import { DEMO_COMPLAINTS, DEMO_KB_ARTICLES } from "../../src/constants/complaints.js";

function renderWidget(overrides = {}) {
  const props = {
    demoMode: true,
    complaints: DEMO_COMPLAINTS,
    kbArticles: DEMO_KB_ARTICLES,
    onPrefillComplaint: vi.fn(),
    onOpenTicket: vi.fn(),
    onOpenSos: vi.fn(),
    onOpenKb: vi.fn(),
    ...overrides,
  };
  return { ...render(<ChatbotWidget {...props} />), props };
}

describe("ChatbotWidget", () => {
  it("opens panel, tracks ticket IDs, and triggers View ticket callback", async () => {
    const user = userEvent.setup();
    const { props } = renderWidget();

    await user.click(screen.getByRole("button", { name: "AI Assistant" }));
    expect(screen.getByRole("region", { name: "AI Grievance Assistant" })).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Ask about C001/i);
    await user.type(input, "What is the status of C001?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    const viewBtn = await screen.findByRole("button", { name: "View C001" });
    await user.click(viewBtn);
    expect(props.onOpenTicket).toHaveBeenCalledWith("C001");
  });

  it("detects SOS intent, KB FAQ intent, and complaint drafting intent", async () => {
    const user = userEvent.setup();
    const { props } = renderWidget();

    // 1. SOS Emergency
    await user.click(screen.getByRole("button", { name: "AI Assistant" }));
    await user.type(screen.getByPlaceholderText(/Ask about C001/i), "Emergency fire in hostel");
    await user.click(screen.getByRole("button", { name: "Send" }));

    const sosBtn = await screen.findByRole("button", { name: "Trigger Emergency SOS" });
    await user.click(sosBtn);
    expect(props.onOpenSos).toHaveBeenCalledTimes(1);

    // 2. KB FAQ suggestion
    await user.click(screen.getByRole("button", { name: "AI Assistant" }));
    await user.type(screen.getByPlaceholderText(/Ask about C001/i), "How to fix wifi disconnects?");
    await user.click(screen.getByRole("button", { name: "Send" }));

    const kbBtn = await screen.findByRole("button", { name: "Open Knowledge Base" });
    await user.click(kbBtn);
    expect(props.onOpenKb).toHaveBeenCalledTimes(1);

    // 3. Draft complaint prefill
    await user.click(screen.getByRole("button", { name: "AI Assistant" }));
    await user.type(
      screen.getByPlaceholderText(/Ask about C001/i),
      "Broken bench and loose fan in Lecture Hall 202"
    );
    await user.click(screen.getByRole("button", { name: "Send" }));

    const draftBtn = await screen.findByRole("button", { name: "Create Pre-filled Complaint" });
    await user.click(draftBtn);
    expect(props.onPrefillComplaint).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Broken bench and loose fan in Lecture Hall 202",
      })
    );
  });

  it("falls back to local intelligence when live chatbot API fails and closes via Close button", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));

    renderWidget({ demoMode: false });

    await user.click(screen.getByRole("button", { name: "AI Assistant" }));
    await user.type(screen.getByPlaceholderText(/Ask about C001/i), "Hello");
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText(/Tell me about a campus issue/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "AI Grievance Assistant" })).not.toBeInTheDocument();
  });
});
