import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationCenterView } from "../../src/components/NotificationCenterView.jsx";
import { notificationSystemApi } from "../../src/services/apiClient.js";

const mockPrefs = {
  language: "en",
  digestMode: "instant",
  quietHours: { enabled: false, start: "22:00", end: "07:00", timezone: "Asia/Kolkata" },
  channels: {
    complaint_created: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    status_updated: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    assigned: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    comment_added: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
    sla_warning: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    sla_escalated: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    sos_alert: { inApp: true, email: true, sms: true, whatsapp: true, webPush: true },
    digest: { inApp: true, email: true, sms: false, whatsapp: false, webPush: false },
  },
};

const mockTemplates = [
  {
    templateKey: "complaint_created",
    name: "Complaint Registered",
    eventType: "complaint_created",
    variables: ["recipientName", "ticketId", "category"],
    locales: {
      en: {
        subject: "[{{ticketId}}] Registered",
        htmlBody: "<p>Hello {{recipientName}}</p>",
        textBody: "Hello {{recipientName}}",
        smsBody: "CMS {{ticketId}}",
        pushTitle: "Ticket {{ticketId}}",
        pushBody: "{{category}}",
      },
      kn: {
        subject: "[{{ticketId}}] ದೂರು ದಾಖಲಾಗಿದೆ",
        htmlBody: "<p>ನಮಸ್ಕಾರ {{recipientName}}</p>",
        textBody: "ನಮಸ್ಕಾರ {{recipientName}}",
        smsBody: "CMS {{ticketId}}",
        pushTitle: "ದೂರು {{ticketId}}",
        pushBody: "{{category}}",
      },
      hi: {
        subject: "[{{ticketId}}] शिकायत दर्ज",
        htmlBody: "<p>नमस्ते {{recipientName}}</p>",
        textBody: "नमस्ते {{recipientName}}",
        smsBody: "CMS {{ticketId}}",
        pushTitle: "शिकायत {{ticketId}}",
        pushBody: "{{category}}",
      },
      ta: {
        subject: "[{{ticketId}}] புகார் பதிவு",
        htmlBody: "<p>வணக்கம் {{recipientName}}</p>",
        textBody: "வணக்கம் {{recipientName}}",
        smsBody: "CMS {{ticketId}}",
        pushTitle: "புகார் {{ticketId}}",
        pushBody: "{{category}}",
      },
    },
  },
];

describe("NotificationCenterView", () => {
  beforeEach(() => {
    vi.spyOn(notificationSystemApi, "getPreferences").mockResolvedValue({
      preferences: mockPrefs,
      pushSubscriptionsCount: 1,
    });
    vi.spyOn(notificationSystemApi, "updatePreferences").mockResolvedValue({
      preferences: { ...mockPrefs, language: "kn", digestMode: "daily" },
      pushSubscriptionsCount: 1,
    });
    vi.spyOn(notificationSystemApi, "previewDigest").mockResolvedValue({
      digest: {
        audience: "officer",
        frequency: "daily",
        counts: { pending: 2, atRisk: 1, overdue: 1, updated: 0 },
        rendered: {
          subject: "Campus CMS Daily Officer Digest — 1 Overdue · 1 At-Risk",
          textBody: "Overdue: C001",
        },
      },
    });
    vi.spyOn(notificationSystemApi, "getDeliveryLogs").mockResolvedValue({
      logs: [
        {
          deliveryId: "DLV-9001",
          channel: "Email",
          provider: "smtp-nodemailer",
          eventType: "complaint_created",
          recipientEmail: "student@campus.edu",
          ticketId: "C001",
          language: "en",
          status: "opened",
          attempts: 1,
          subject: "[C001] Registered",
        },
      ],
      summary: { total: 1, sent: 0, delivered: 0, opened: 1, failed: 0, openRatePct: 100 },
    });
    vi.spyOn(notificationSystemApi, "listTemplates").mockResolvedValue({
      templates: mockTemplates,
    });
    vi.spyOn(notificationSystemApi, "previewTemplate").mockResolvedValue({
      preview: {
        locale: "kn",
        subject: "[C001] ದೂರು ದಾಖಲಾಗಿದೆ",
        smsBody: "CMS C001",
        pushTitle: "ದೂರು C001",
        pushBody: "Hostel",
        textBody: "ನಮಸ್ಕಾರ Aarav Sharma",
      },
    });
    vi.spyOn(notificationSystemApi, "updateTemplate").mockResolvedValue({
      template: mockTemplates[0],
    });
    vi.spyOn(notificationSystemApi, "getQueueStats").mockResolvedValue({
      mode: "in-memory",
      workers: { completed: 12, failed: 1 },
      deadLetterQueue: { failed: 1, replayed: 0, discarded: 0 },
      providers: {
        smtp: { configured: true },
        sms: { configured: true },
        whatsapp: { configured: false },
        webPush: { configured: true },
      },
    });
    vi.spyOn(notificationSystemApi, "listFailedJobs").mockResolvedValue({
      jobs: [
        {
          dlqId: "DLQ-441",
          channel: "SMS",
          eventType: "sla_warning",
          recipientEmail: "coord@campus.edu",
          ticketId: "C002",
          attemptsMade: 3,
          lastError: "Twilio 503 timeout",
          status: "failed",
        },
      ],
    });
    vi.spyOn(notificationSystemApi, "retryFailedJob").mockResolvedValue({ entry: { status: "replayed" } });
    vi.spyOn(notificationSystemApi, "runDigest").mockResolvedValue({
      eligibleUsers: 4,
      totalQueued: 8,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders user preferences, saves updates, and previews digest", async () => {
    const onToast = vi.fn();
    render(
      <NotificationCenterView
        currentUser={{ name: "Adithya M", role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok-admin"
        demoMode={false}
        onToast={onToast}
      />
    );

    await waitFor(() => expect(notificationSystemApi.getPreferences).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("Preferred Notification Language"), {
      target: { value: "kn" },
    });
    fireEvent.change(screen.getByLabelText("Digest Frequency"), {
      target: { value: "daily" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Preferences" }));

    await waitFor(() => expect(notificationSystemApi.updatePreferences).toHaveBeenCalled());
    expect(onToast).toHaveBeenCalledWith("Notification preferences saved.", "success");

    fireEvent.click(screen.getByRole("button", { name: "Preview My Digest" }));
    await waitFor(() =>
      expect(screen.getByText(/Campus CMS Daily Officer Digest/i)).toBeInTheDocument()
    );
  });

  it("displays delivery logs, multilingual template live preview, and admin DLQ retry/digest controls", async () => {
    const onToast = vi.fn();
    render(
      <NotificationCenterView
        currentUser={{ name: "Adithya M", role: "Administrator", email: "admin@campus.edu" }}
        accessToken="tok-admin"
        demoMode={false}
        onToast={onToast}
      />
    );

    // Delivery Logs tab
    fireEvent.click(screen.getByRole("tab", { name: "Delivery Logs" }));
    await waitFor(() => expect(screen.getByText("DLV-9001")).toBeInTheDocument());
    expect(screen.getByText("100%")).toBeInTheDocument();

    // Multilingual Templates tab
    fireEvent.click(screen.getByRole("tab", { name: "Multilingual Templates" }));
    await waitFor(() => expect(notificationSystemApi.listTemplates).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "ಕನ್ನಡ (KN)" }));
    fireEvent.click(screen.getByRole("button", { name: "Live Preview" }));
    await waitFor(() => expect(screen.getByText(/\[C001\] ದೂರು ದಾಖಲಾಗಿದೆ/)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    await waitFor(() => expect(notificationSystemApi.updateTemplate).toHaveBeenCalled());

    // Admin Failed Jobs (DLQ) & Queue tab
    fireEvent.click(screen.getByRole("tab", { name: "Failed Jobs & Queue" }));
    await waitFor(() => expect(screen.getByText("DLQ-441")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(notificationSystemApi.retryFailedJob).toHaveBeenCalledWith("tok-admin", "DLQ-441"));

    fireEvent.click(screen.getByRole("button", { name: "Run Daily Digest" }));
    await waitFor(() => expect(notificationSystemApi.runDigest).toHaveBeenCalled());
  });

  it("hides admin template and failed jobs tabs from students", async () => {
    render(
      <NotificationCenterView
        currentUser={{ name: "Aarav Sharma", role: "Student", email: "student@campus.edu" }}
        accessToken="tok-student"
        demoMode={false}
      />
    );

    await waitFor(() => expect(notificationSystemApi.getPreferences).toHaveBeenCalled());
    expect(screen.getByRole("tab", { name: "My Preferences" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Delivery Logs" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Multilingual Templates" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Failed Jobs & Queue" })).not.toBeInTheDocument();
  });
});
