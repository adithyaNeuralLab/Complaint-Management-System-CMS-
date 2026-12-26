import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IntegrationsHubView } from "../../src/components/IntegrationsHubView.jsx";
import { createTranslator } from "../../src/i18n/translations.js";

describe("IntegrationsHubView (v4.13.0)", () => {
  const adminUser = {
    name: "Adithya M",
    email: "admin@campus.edu",
    role: "Administrator",
    department: "Administration",
  };

  it("renders all 6 integration tabs and supports Chat Bots, Calendar ICS, ERP Conflicts, Webhooks, Developer SDK & Email-to-Ticket", async () => {
    const onToast = vi.fn();
    render(
      <IntegrationsHubView
        currentUser={adminUser}
        accessToken=""
        demoMode={true}
        onToast={onToast}
        t={createTranslator("en")}
      />
    );

    // 1. Chat Bots tab (default)
    expect(screen.getByText(/Multi-Channel Bot Endpoints/i)).toBeInTheDocument();
    expect(screen.getByText(/Telegram Bot API/i)).toBeInTheDocument();
    expect(screen.getByText(/Slack Events & Slash Bot/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Send Bot Message/i }));
    await waitFor(() => {
      expect(screen.getByText(/shared RAG\/LLM chatbot service/i)).toBeInTheDocument();
    });

    // 2. Calendar Sync tab
    fireEvent.click(screen.getByRole("tab", { name: /Calendar Sync/i }));
    expect(screen.getByTestId("ics-feed-url")).toHaveTextContent("/api/integrations/calendar/ics/");
    fireEvent.click(screen.getByRole("button", { name: /Connect Outlook Calendar/i }));
    expect(screen.getByText(/OUTLOOK/i)).toBeInTheDocument();

    // 3. ERP / LMS & SCIM tab
    fireEvent.click(screen.getByRole("tab", { name: /ERP \/ LMS & SCIM/i }));
    expect(screen.getByText(/Campus Moodle LMS Connector/i)).toBeInTheDocument();
    expect(screen.getByText(/DEPARTMENT_MISMATCH/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Accept Incoming/i }));
    await waitFor(() => {
      expect(screen.getByText(/\[Status: accept_incoming\]/i)).toBeInTheDocument();
    });

    // 4. Outbound Webhooks tab
    fireEvent.click(screen.getByRole("tab", { name: /Outbound Webhooks/i }));
    expect(screen.getByText(/Campus Operations SIEM/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Test Fire/i }));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/Test-fired HMAC webhook/i));

    // 5. Developer API & Auto-Generated SDK tab
    fireEvent.click(screen.getByRole("tab", { name: /Developer API & SDK/i }));
    expect(screen.getByTestId("sdk-snippet-code")).toHaveTextContent("CampusCmsClient");
    fireEvent.click(screen.getByRole("button", { name: /Python \(requests\)/i }));
    expect(screen.getByTestId("sdk-snippet-code")).toHaveTextContent("import requests");

    fireEvent.change(screen.getByPlaceholderText(/Student Mobile Widget API Key/i), {
      target: { value: "Portal Widget Key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate Scoped API Key/i }));
    expect(screen.getByTestId("created-api-key")).toHaveTextContent("cms_live_");

    // 6. Email-to-Ticket tab
    fireEvent.click(screen.getByRole("tab", { name: /Email-to-Ticket/i }));
    expect(screen.getByText(/Email-to-Ticket Inbound Parser/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Process Inbound Email/i }));
    expect(onToast).toHaveBeenCalledWith(expect.stringMatching(/Processed inbound email/i));
  });
});
