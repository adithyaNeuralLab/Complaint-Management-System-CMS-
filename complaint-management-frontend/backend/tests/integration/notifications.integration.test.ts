import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NotificationDeadLetter,
  NotificationDeliveryLog,
  NotificationTemplate,
  User,
} from "../../models";
import {
  closeNotificationQueue,
  createVapidJwt,
  enqueueTemplatedNotification,
  getVapidConfig,
  isWithinQuietHours,
  resetNotificationProviderOverrides,
  sendEmailViaSmtp,
  sendSmsViaProvider,
  sendWebPushViaVapid,
  sendWhatsAppViaCloudApi,
  setNotificationProviderOverrides,
  shouldSendChannel,
  getDefaultNotificationPreferences,
} from "../../services/notifications";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Production Notification System Integration (Queue/DLQ, Providers, Preferences, Templates, Digests & Tracking)", () => {
  let app: Express;
  const savedEnv: Record<string, string | undefined> = {};

  function setTempEnv(key: string, value: string | undefined): void {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    resetNotificationProviderOverrides();
    await resetTestDatabase();
  });

  afterEach(async () => {
    resetNotificationProviderOverrides();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
      delete savedEnv[k];
    }
    await closeNotificationQueue();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("delivers via mocked SMTP (Nodemailer), Twilio SMS, MSG91 SMS, WhatsApp Cloud API, and Web Push VAPID", async () => {
    // 1. SMTP via Nodemailer mocked transport
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: "<smtp-msg-001@campus.edu>" });
    setNotificationProviderOverrides({
      smtpTransport: { sendMail: sendMailMock },
    });

    const basePayload = {
      deliveryId: "DLV-PROV01",
      channel: "Email" as const,
      eventType: "complaint_created",
      templateKey: "complaint_created",
      language: "en" as const,
      ticketId: "C001",
      recipientEmail: "student@campus.edu",
      recipientPhone: "+919845010001",
      recipientRole: "Student",
      subject: "[C001] Complaint Registered",
      htmlBody: "<p>Hello Aarav</p>",
      textBody: "Hello Aarav",
      smsBody: "Campus CMS: Ticket C001 logged",
      pushTitle: "Complaint C001 Logged",
      pushBody: "Hostel issue assigned",
    };

    const emailRes = await sendEmailViaSmtp(basePayload);
    expect(emailRes.provider).toBe("smtp-nodemailer");
    expect(emailRes.providerMessageId).toBe("<smtp-msg-001@campus.edu>");
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock.mock.calls[0][0].headers["X-CMS-Delivery-Id"]).toBe("DLV-PROV01");

    // 2. Twilio SMS with mocked fetch
    const twilioFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ sid: "SM1234567890" }),
      text: async () => "",
    });
    setTempEnv("SMS_PROVIDER", "twilio");
    setTempEnv("TWILIO_ACCOUNT_SID", "AC_TEST_SID");
    setTempEnv("TWILIO_AUTH_TOKEN", "test_auth_token");
    setTempEnv("TWILIO_FROM_NUMBER", "+15005550006");
    setNotificationProviderOverrides({ fetchImpl: twilioFetch as unknown as typeof fetch });

    const twilioRes = await sendSmsViaProvider({ ...basePayload, channel: "SMS" });
    expect(twilioRes.provider).toBe("twilio");
    expect(twilioRes.providerMessageId).toBe("SM1234567890");
    expect(String(twilioFetch.mock.calls[0][0])).toContain("api.twilio.com");

    // 3. MSG91 SMS with mocked fetch
    const msg91Fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ request_id: "MSG91-REQ-99" }),
      text: async () => "",
    });
    setTempEnv("SMS_PROVIDER", "msg91");
    setTempEnv("MSG91_AUTH_KEY", "msg91_secret_key");
    setTempEnv("MSG91_FLOW_ID", "flow_abc_123");
    setNotificationProviderOverrides({ fetchImpl: msg91Fetch as unknown as typeof fetch });

    const msg91Res = await sendSmsViaProvider({ ...basePayload, channel: "SMS" });
    expect(msg91Res.provider).toBe("msg91");
    expect(msg91Res.providerMessageId).toBe("MSG91-REQ-99");
    expect(String(msg91Fetch.mock.calls[0][0])).toContain("control.msg91.com");

    // 4. WhatsApp Cloud API with mocked fetch
    const waFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.HBgMOTE5ODQ1" }] }),
      text: async () => "",
    });
    setTempEnv("WHATSAPP_PHONE_NUMBER_ID", "10987654321");
    setTempEnv("WHATSAPP_ACCESS_TOKEN", "EAAG_test_token");
    setNotificationProviderOverrides({ fetchImpl: waFetch as unknown as typeof fetch });

    const waRes = await sendWhatsAppViaCloudApi({ ...basePayload, channel: "WhatsApp" });
    expect(waRes.provider).toBe("whatsapp-cloud");
    expect(waRes.providerMessageId).toBe("wamid.HBgMOTE5ODQ1");
    expect(String(waFetch.mock.calls[0][0])).toContain("graph.facebook.com");

    // 5. Web Push with VAPID ES256 JWT + mocked fetch
    const vapid = getVapidConfig();
    const jwt = createVapidJwt("https://fcm.googleapis.com", vapid);
    expect(jwt.split(".")).toHaveLength(3);

    const pushFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      headers: new Headers({ location: "https://fcm.googleapis.com/msg/77" }),
      text: async () => "",
    });
    setNotificationProviderOverrides({ fetchImpl: pushFetch as unknown as typeof fetch });

    const pushRes = await sendWebPushViaVapid({
      ...basePayload,
      channel: "WebPush",
      pushSubscriptions: [
        {
          endpoint: "https://fcm.googleapis.com/fcm/send/sub-device-1",
          keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQ", auth: "tBHItJI5svbpez7KI4CCXg" },
          createdAt: new Date().toISOString(),
        },
      ],
    });
    expect(pushRes.provider).toBe("web-push-vapid");
    expect(pushRes.providerMessageId).toBe("https://fcm.googleapis.com/msg/77");
    const pushHeaders = pushFetch.mock.calls[0][1].headers as Record<string, string>;
    expect(pushHeaders.Authorization).toMatch(/^vapid t=[^,]+, k=/);
  });

  it("retries failed jobs with backoff, moves exhausted jobs to DLQ, and lets Admin retry or discard", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // Case A: transient failure twice, succeeds on 3rd attempt
    let callCount = 0;
    setNotificationProviderOverrides({
      emailSender: async () => {
        callCount += 1;
        if (callCount < 3) throw new Error(`SMTP transient error #${callCount}`);
        return { provider: "smtp-nodemailer", providerMessageId: "smtp-recovered-3", status: "sent" };
      },
    });

    const recovered = await enqueueTemplatedNotification({
      eventType: "complaint_created",
      ticketId: "C001",
      recipientEmail: "student@campus.edu",
      channels: ["Email"],
      variables: { category: "Hostel", location: "Block B", priority: "High", department: "Hostel", slaDue: "24h" },
      queueOptions: { maxAttempts: 3, retryBaseMs: 5, awaitCompletion: true },
    });
    expect(callCount).toBe(3);
    expect(recovered.queued[0].status).toBe("sent");

    // Case B: persistent failure moves job to Dead-Letter Queue
    setNotificationProviderOverrides({
      smsSender: async () => {
        throw new Error("Twilio 503 Service Unavailable");
      },
    });

    const failedDispatch = await enqueueTemplatedNotification({
      eventType: "sla_warning",
      ticketId: "C002",
      recipientEmail: "coord@campus.edu",
      recipientPhone: "+919845010003",
      channels: ["SMS"],
      variables: { category: "IT & Wi-Fi", slaDue: "2026-12-20", riskPercent: 85 },
      queueOptions: { maxAttempts: 2, retryBaseMs: 5, awaitCompletion: true },
    });
    expect(failedDispatch.queued[0].status).toBe("failed");

    const dlqListRes = await request(app)
      .get("/api/notifications/failed-jobs?status=failed")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(dlqListRes.status).toBe(200);
    expect(dlqListRes.body.jobs.length).toBeGreaterThanOrEqual(1);
    const failedJob = dlqListRes.body.jobs[0];
    expect(failedJob.lastError).toContain("Twilio 503");

    // Restore SMS provider and replay the failed job
    setNotificationProviderOverrides({
      smsSender: async () => ({
        provider: "twilio",
        providerMessageId: "SM-REPLAY-OK",
        status: "sent",
      }),
    });

    const retryRes = await request(app)
      .post(`/api/notifications/failed-jobs/${failedJob.dlqId}/retry`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.entry.status).toBe("replayed");

    // Create another DLQ entry and discard it
    const extraDlq = await NotificationDeadLetter.create({
      dlqId: "DLQ-DISCARD01",
      originalJobId: "mem-discard",
      deliveryId: "DLV-DISCARD01",
      channel: "WhatsApp",
      eventType: "status_updated",
      recipientEmail: "student@campus.edu",
      ticketId: "C003",
      payload: { deliveryId: "DLV-DISCARD01", channel: "WhatsApp" },
      attemptsMade: 3,
      lastError: "Invalid phone number",
      status: "failed",
      failedAt: new Date(),
    });

    const discardRes = await request(app)
      .delete(`/api/notifications/failed-jobs/${extraDlq.dlqId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(discardRes.status).toBe(200);
    expect(discardRes.body.discarded).toBe(true);
    expect(discardRes.body.job.status).toBe("discarded");

    // Check queue stats endpoint
    const statsRes = await request(app)
      .get("/api/notifications/queue/stats")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.mode).toBe("in-memory");
    expect(statsRes.body.deadLetterQueue.replayed).toBeGreaterThanOrEqual(1);
    expect(statsRes.body.deadLetterQueue.discarded).toBeGreaterThanOrEqual(1);
  });

  it("manages per-user preferences, quiet hours suppression, SOS bypass, and Web Push subscriptions", async () => {
    const student = await loginAs(app, "student@campus.edu");

    // Fetch default preferences
    const getRes = await request(app)
      .get("/api/notifications/preferences")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.preferences.language).toBe("en");
    expect(getRes.body.preferences.digestMode).toBe("instant");

    // Update preferences: Kannada language, daily digest, quiet hours 22:00-07:00, disable SMS for status_updated
    const putRes = await request(app)
      .put("/api/notifications/preferences")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        language: "kn",
        digestMode: "daily",
        quietHours: { enabled: true, start: "22:00", end: "07:00", timezone: "UTC" },
        channels: {
          status_updated: { inApp: true, email: true, sms: false, whatsapp: false, webPush: true },
        },
      });
    expect(putRes.status).toBe(200);
    expect(putRes.body.preferences.language).toBe("kn");
    expect(putRes.body.preferences.digestMode).toBe("daily");
    expect(putRes.body.preferences.quietHours.enabled).toBe(true);

    // Pure quiet-hours unit check (23:30 UTC is inside 22:00-07:00, 12:00 UTC is outside)
    const lateNight = new Date("2026-12-19T23:30:00.000Z");
    const midday = new Date("2026-12-19T12:00:00.000Z");
    expect(isWithinQuietHours(putRes.body.preferences.quietHours, lateNight)).toBe(true);
    expect(isWithinQuietHours(putRes.body.preferences.quietHours, midday)).toBe(false);

    // Routine notification during quiet hours suppresses Email/SMS/WebPush but allows In-App
    const routineQuiet = await enqueueTemplatedNotification({
      eventType: "status_updated",
      ticketId: "C001",
      recipientEmail: "student@campus.edu",
      channels: ["In-App", "Email", "WebPush"],
      variables: { status: "In Progress", assignee: "Vikram", note: "Checking" },
      now: lateNight,
      queueOptions: { awaitCompletion: true },
    });
    expect(routineQuiet.language).toBe("kn");
    expect(routineQuiet.queued.map((q) => q.channel)).toEqual(["In-App"]);
    expect(routineQuiet.suppressed.map((s) => s.channel)).toEqual(["Email", "WebPush"]);

    // Emergency SOS ALWAYS bypasses quiet hours and digest deferral
    const defaultPrefs = getDefaultNotificationPreferences("Student");
    defaultPrefs.quietHours = { enabled: true, start: "00:00", end: "23:59", timezone: "UTC" };
    expect(shouldSendChannel(defaultPrefs, "sos_alert", "SMS", lateNight).allow).toBe(true);

    const sosResult = await enqueueTemplatedNotification({
      eventType: "sos_alert",
      ticketId: "C999",
      recipientEmail: "student@campus.edu",
      recipientPhone: "+919845010001",
      channels: ["Email", "SMS"],
      variables: { sosType: "Medical", location: "Hostel B", description: "Urgent help" },
      now: lateNight,
      queueOptions: { awaitCompletion: true },
    });
    expect(sosResult.suppressed).toHaveLength(0);
    expect(sosResult.queued).toHaveLength(2);

    // Web Push VAPID public key + subscribe/unsubscribe
    const vapidRes = await request(app).get("/api/notifications/push/vapid-public-key");
    expect(vapidRes.status).toBe(200);
    expect(vapidRes.body.publicKey).toBeTruthy();

    const subRes = await request(app)
      .post("/api/notifications/push/subscribe")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        endpoint: "https://fcm.googleapis.com/fcm/send/student-device-99",
        keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQ", auth: "tBHItJI5svbpez7KI4CCXg" },
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.count).toBe(1);

    const unsubRes = await request(app)
      .delete("/api/notifications/push/subscribe")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ endpoint: "https://fcm.googleapis.com/fcm/send/student-device-99" });
    expect(unsubRes.status).toBe(200);
    expect(unsubRes.body.count).toBe(0);
  });

  it("supports admin-editable EN/KN/HI/TA templates with HTML escaping and live preview", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    const listRes = await request(app)
      .get("/api/notifications/templates")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.templates.length).toBeGreaterThanOrEqual(7);

    // Create a custom multilingual template
    const createRes = await request(app)
      .post("/api/notifications/templates")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        templateKey: "custom_maintenance_notice",
        name: "Maintenance Notice",
        eventType: "status_updated",
        variables: ["recipientName", "location"],
        locales: {
          en: {
            subject: "Maintenance at {{location}}",
            htmlBody: "<p>Hi {{recipientName}}, work scheduled at {{location}}.</p>",
            textBody: "Hi {{recipientName}}, work at {{location}}.",
            smsBody: "Maintenance at {{location}}",
            pushTitle: "Maintenance Alert",
            pushBody: "Scheduled at {{location}}",
          },
          hi: {
            subject: "{{location}} पर रखरखाव सूचना",
            htmlBody: "<p>नमस्ते {{recipientName}}, {{location}} पर कार्य निर्धारित है।</p>",
            textBody: "{{location}} पर कार्य।",
            smsBody: "{{location}} रखरखाव",
            pushTitle: "रखरखाव सूचना",
            pushBody: "{{location}}",
          },
        },
      });
    expect(createRes.status).toBe(201);

    // Live preview in Hindi + verify XSS HTML escaping
    const previewRes = await request(app)
      .post("/api/notifications/templates/preview")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        templateKey: "custom_maintenance_notice",
        locale: "hi",
        variables: {
          recipientName: "<script>alert(1)</script>Aarav",
          location: "Block A",
        },
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.preview.subject).toBe("Block A पर रखरखाव सूचना");
    expect(previewRes.body.preview.htmlBody).toContain("&lt;script&gt;alert(1)&lt;/script&gt;Aarav");
    expect(previewRes.body.preview.htmlBody).not.toContain("<script>");

    // Update Tamil locale & delete template
    const updateRes = await request(app)
      .put("/api/notifications/templates/custom_maintenance_notice")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        locales: {
          ta: {
            subject: "{{location}} பராமரிப்பு அறிவிப்பு",
            htmlBody: "<p>வணக்கம் {{recipientName}}</p>",
            textBody: "வணக்கம் {{recipientName}}",
            smsBody: "{{location}} பராமரிப்பு",
            pushTitle: "பராமரிப்பு",
            pushBody: "{{location}}",
          },
        },
      });
    expect(updateRes.status).toBe(200);
    const updatedDoc = await NotificationTemplate.findOne({ templateKey: "custom_maintenance_notice" }).lean();
    expect(updatedDoc?.locales.ta.subject).toContain("பராமரிப்பு");

    const delRes = await request(app)
      .delete("/api/notifications/templates/custom_maintenance_notice")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });

  it("generates officer & student digests and tracks full delivery lifecycle (sent -> delivered -> opened)", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // Set student to daily digest & officer to daily digest
    await User.findOneAndUpdate(
      { email: "coord@campus.edu" },
      { $set: { "notificationPreferences.digestMode": "daily", "notificationPreferences.language": "en" } }
    );
    await User.findOneAndUpdate(
      { email: "student@campus.edu" },
      { $set: { "notificationPreferences.digestMode": "daily", "notificationPreferences.language": "ta" } }
    );

    // Officer digest preview (pending, at-risk, overdue)
    const officerDigestRes = await request(app)
      .get("/api/notifications/digests/preview?frequency=daily")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(officerDigestRes.status).toBe(200);
    expect(officerDigestRes.body.digest.audience).toBe("officer");
    expect(officerDigestRes.body.digest.rendered.subject).toContain("Officer Digest");

    // Student digest preview (status updates)
    const studentDigestRes = await request(app)
      .get("/api/notifications/digests/preview?frequency=weekly")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(studentDigestRes.status).toBe(200);
    expect(studentDigestRes.body.digest.audience).toBe("student");

    // Admin triggers daily digest batch
    const sentEmails: Array<{ to: string; html: string }> = [];
    setNotificationProviderOverrides({
      smtpTransport: {
        sendMail: (async (mail: { to?: unknown; html?: unknown }) => {
          sentEmails.push({ to: String(mail.to || ""), html: String(mail.html || "") });
          return { messageId: `digest-msg-${sentEmails.length}` };
        }) as unknown as { sendMail: ReturnType<typeof vi.fn> }["sendMail"],
      },
    });

    const runDigestRes = await request(app)
      .post("/api/notifications/digests/run")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ frequency: "daily", dryRun: false, includeAllUsers: false });
    expect(runDigestRes.status).toBe(200);
    expect(runDigestRes.body.eligibleUsers).toBeGreaterThanOrEqual(2);
    expect(runDigestRes.body.totalQueued).toBeGreaterThanOrEqual(2);

    // Find an Email delivery log and walk it through delivered webhook -> open pixel
    const emailLog = await NotificationDeliveryLog.findOne({ channel: "Email" }).lean();
    expect(emailLog).toBeTruthy();
    const deliveryId = emailLog!.deliveryId;

    setTempEnv("NOTIFICATION_WEBHOOK_SECRET", "top-secret-hook");
    // Wrong secret rejected with 403
    const badHook = await request(app)
      .post("/api/notifications/webhooks/delivery")
      .set("x-notification-webhook-secret", "wrong")
      .send({ deliveryId, status: "delivered" });
    expect(badHook.status).toBe(403);

    // Valid webhook marks delivered
    const deliveredHook = await request(app)
      .post("/api/notifications/webhooks/delivery")
      .set("x-notification-webhook-secret", "top-secret-hook")
      .send({ deliveryId, status: "delivered" });
    expect(deliveredHook.status).toBe(200);
    expect(deliveredHook.body.delivery.status).toBe("delivered");

    // Tracking pixel marks opened and returns image/gif
    const pixelRes = await request(app).get(`/api/notifications/track/open/${deliveryId}`);
    expect(pixelRes.status).toBe(200);
    expect(pixelRes.headers["content-type"]).toContain("image/gif");

    // Delivery logs endpoint reflects opened status & openRatePct > 0
    const logsRes = await request(app)
      .get("/api/notifications/delivery-logs?channel=Email")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.summary.opened).toBeGreaterThanOrEqual(1);
    expect(logsRes.body.summary.openRatePct).toBeGreaterThan(0);
  });

  it("enforces strict RBAC on admin notification endpoints", async () => {
    const student = await loginAs(app, "student@campus.edu");

    // Unauthenticated rejected with 401
    expect((await request(app).get("/api/notifications/preferences")).status).toBe(401);

    // Student denied admin DLQ, digest run, queue stats, template mutations & dispatch
    expect(
      (
        await request(app)
          .get("/api/notifications/failed-jobs")
          .set("Authorization", `Bearer ${student.accessToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/notifications/digests/run")
          .set("Authorization", `Bearer ${student.accessToken}`)
          .send({ frequency: "daily" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/notifications/queue/stats")
          .set("Authorization", `Bearer ${student.accessToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/notifications/dispatch")
          .set("Authorization", `Bearer ${student.accessToken}`)
          .send({ eventType: "status_updated" })
      ).status
    ).toBe(403);
  });
});
