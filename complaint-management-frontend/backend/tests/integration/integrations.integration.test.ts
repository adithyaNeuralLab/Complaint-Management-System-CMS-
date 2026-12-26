import crypto from "crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Complaint, CourseEnrollment, User } from "../../models";
import {
  resetApiKeyRateLimits,
  setWebhookHttpTransport,
  verifyWebhookSignature,
} from "../../services/integrations";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Integrations Hub v4.13.0 — Chat Bots, Calendar Sync, ERP/LMS/SCIM, HMAC Webhooks, Developer API & Email-to-Ticket", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    resetApiKeyRateLimits();
    setWebhookHttpTransport(null);
  });

  afterEach(() => {
    setWebhookHttpTransport(null);
    resetApiKeyRateLimits();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("verifies signatures & handles Telegram, Slack, Teams & WhatsApp bots reusing the chatbot service", async () => {
    // 1. WhatsApp Cloud API GET verification challenge
    const waChallenge = await request(app)
      .get("/api/integrations/bots/whatsapp/webhook")
      .query({
        "hub.mode": "subscribe",
        "hub.verify_token": "cms-whatsapp-verify-token",
        "hub.challenge": "CHALLENGE_9988",
      });
    expect(waChallenge.status).toBe(200);
    expect(waChallenge.text).toBe("CHALLENGE_9988");

    // 2. Reject invalid Telegram secret token
    const badTg = await request(app)
      .post("/api/integrations/bots/telegram/webhook")
      .set("X-Telegram-Bot-Api-Secret-Token", "wrong-secret")
      .send({ message: { from: { id: 101, first_name: "Aarav" }, chat: { id: 101 }, text: "/help" } });
    expect(badTg.status).toBe(401);

    // 3. Valid Telegram /file command creates a real Complaint
    const tgFile = await request(app)
      .post("/api/integrations/bots/telegram/webhook")
      .set("X-Telegram-Bot-Api-Secret-Token", "cms-telegram-dev-secret")
      .send({
        message: {
          from: { id: 4041, first_name: "Aarav", last_name: "Sharma" },
          chat: { id: 4041 },
          text: "/file Hostel Block B corridor water pipe is leaking badly",
        },
      });
    expect(tgFile.status).toBe(200);
    expect(tgFile.body.intent).toBe("file_complaint");
    const createdTicketId = tgFile.body.complaintId as string;
    expect(createdTicketId).toMatch(/^(C\d+|CMP-)/);

    // 4. Signed Slack HMAC-SHA256 /status check + replay guard
    const slackPayload = JSON.stringify({
      event: { user: "U-SLACK-1", channel: "C-HELP", text: `/status ${createdTicketId}` },
    });
    const tsNow = String(Math.floor(Date.now() / 1000));
    const slackSig =
      "v0=" +
      crypto
        .createHmac("sha256", "cms-slack-dev-secret")
        .update(`v0:${tsNow}:${slackPayload}`)
        .digest("hex");

    const slackOk = await request(app)
      .post("/api/integrations/bots/slack/webhook")
      .set("Content-Type", "application/json")
      .set("X-Slack-Request-Timestamp", tsNow)
      .set("X-Slack-Signature", slackSig)
      .send(slackPayload);
    expect(slackOk.status).toBe(200);
    expect(slackOk.body.intent).toBe("check_status");
    expect(slackOk.body.replyText).toContain(createdTicketId);

    // Stale Slack timestamp rejected (> 5 min)
    const oldTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig =
      "v0=" +
      crypto
        .createHmac("sha256", "cms-slack-dev-secret")
        .update(`v0:${oldTs}:${slackPayload}`)
        .digest("hex");
    const slackReplay = await request(app)
      .post("/api/integrations/bots/slack/webhook")
      .set("Content-Type", "application/json")
      .set("X-Slack-Request-Timestamp", oldTs)
      .set("X-Slack-Signature", staleSig)
      .send(slackPayload);
    expect(slackReplay.status).toBe(401);

    // 5. Microsoft Teams general policy question reuses RAG/LLM chatbot service
    const teamsQa = await request(app)
      .post("/api/integrations/bots/teams/webhook")
      .set("X-Teams-Webhook-Secret", "cms-teams-dev-secret")
      .send({
        from: { id: "teams-u1", name: "Dr. Kavita Rao" },
        conversation: { id: "teams-conv-1" },
        text: "How does campus Wi-Fi troubleshooting work?",
      });
    expect(teamsQa.status).toBe(200);
    expect(teamsQa.body.intent).toBe("chatbot_qa");
    expect(teamsQa.body.replyText.length).toBeGreaterThan(10);

    // 6. WhatsApp Cloud API signed webhook
    const waBody = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: "Neha" } }],
                messages: [{ from: "919845010001", text: { body: "/help" } }],
              },
            },
          ],
        },
      ],
    });
    const waSig =
      "sha256=" +
      crypto.createHmac("sha256", "cms-whatsapp-dev-secret").update(waBody).digest("hex");
    const waOk = await request(app)
      .post("/api/integrations/bots/whatsapp/webhook")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", waSig)
      .send(waBody);
    expect(waOk.status).toBe(200);
    expect(waOk.body.intent).toBe("help");
  });

  it("provides per-user RFC 5545 .ics feeds with rotation and Google/Outlook OAuth calendar sync", async () => {
    const student = await loginAs(app, "student@campus.edu");

    // 1. Get calendar status & ICS token
    const statusRes = await request(app)
      .get("/api/integrations/calendar/status")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(statusRes.status).toBe(200);
    const token1 = statusRes.body.icsFeedToken as string;
    expect(token1.length).toBeGreaterThanOrEqual(20);
    expect(statusRes.body.oauthAuthorizeUrls.google.authorizeUrl).toContain("accounts.google.com");
    expect(statusRes.body.oauthAuthorizeUrls.outlook.authorizeUrl).toContain("login.microsoftonline.com");

    // 2. Fetch .ics feed and verify RFC 5545 VCALENDAR + VEVENT structure
    const icsRes = await request(app).get(`/api/integrations/calendar/ics/${token1}`);
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers["content-type"]).toContain("text/calendar");
    expect(icsRes.text).toContain("BEGIN:VCALENDAR");
    expect(icsRes.text).toContain("BEGIN:VEVENT");
    expect(icsRes.text).toContain("END:VCALENDAR");

    // 3. Rotate ICS token -> old token becomes 404
    const rotRes = await request(app)
      .post("/api/integrations/calendar/ics/rotate")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(rotRes.status).toBe(200);
    expect(rotRes.body.icsFeedToken).not.toBe(token1);

    const oldRes = await request(app).get(`/api/integrations/calendar/ics/${token1}`);
    expect(oldRes.status).toBe(404);

    // 4. Connect Google Calendar OAuth & sync appointments + SLA deadlines
    const connRes = await request(app)
      .post("/api/integrations/calendar/connect")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ provider: "google", authCode: "mock-google-code-123" });
    expect(connRes.status).toBe(201);
    expect(connRes.body.connection.tokenStoredEncrypted).toBe(true);

    const syncRes = await request(app)
      .post("/api/integrations/calendar/sync")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ provider: "google" });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.synced[0].provider).toBe("google");
    expect(syncRes.body.synced[0].syncedEventCount).toBeGreaterThanOrEqual(1);
  });

  it("runs ERP/LMS CSV & Moodle sync with conflict report + resolution and SCIM 2.0 user provisioning", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Run Moodle sync with new user, course enrollment, department mismatch & role escalation conflicts
    const syncRes = await request(app)
      .post("/api/integrations/erp/connectors/ERP-MOODLE-01/sync")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        users: [
          {
            externalId: "STU-2026-888",
            name: "Rohan Verma",
            email: "rohan.verma@campus.edu",
            role: "Student",
            department: "Mechanical Engineering",
          },
          {
            externalId: "STU-2026-014",
            name: "Aarav Sharma",
            email: "student@campus.edu",
            role: "Student",
            department: "AI & Data Science", // differs from Computer Science -> DEPARTMENT_MISMATCH
          },
          {
            externalId: "EXT-ADMIN-1",
            name: "Rogue Admin",
            email: "rogue@campus.edu",
            role: "Super Administrator", // blocked -> ROLE_ESCALATION_BLOCKED
            department: "IT",
          },
        ],
        enrollments: [
          {
            courseCode: "ME305",
            courseName: "Thermodynamics & Fluid Mechanics",
            department: "Mechanical Engineering",
            semester: "2026-Odd",
            studentEmail: "rohan.verma@campus.edu",
            facultyEmail: "faculty@campus.edu",
          },
        ],
      });

    expect(syncRes.status).toBe(200);
    expect(syncRes.body.run.status).toBe("completed_with_conflicts");
    expect(syncRes.body.run.stats.created).toBe(1);
    expect(syncRes.body.run.stats.conflicts).toBe(2);
    expect(syncRes.body.run.stats.enrollmentsSynced).toBe(1);

    const enrollment = await CourseEnrollment.findOne({ courseCode: "ME305" }).lean();
    expect(enrollment?.studentEmail).toBe("rohan.verma@campus.edu");

    // 2. Resolve DEPARTMENT_MISMATCH conflict with accept_incoming -> updates User department
    const deptConflict = (
      syncRes.body.run.conflicts as Array<{ conflictId: string; conflictType: string }>
    ).find((c) => c.conflictType === "DEPARTMENT_MISMATCH");
    expect(deptConflict).toBeDefined();

    const resConflict = await request(app)
      .post(
        `/api/integrations/erp/runs/${syncRes.body.run.runId}/conflicts/${deptConflict!.conflictId}/resolve`
      )
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ resolution: "accept_incoming" });
    expect(resConflict.status).toBe(200);

    const updatedStudent = await User.findOne({ email: "student@campus.edu" }).lean();
    expect(updatedStudent?.department).toBe("AI & Data Science");

    // 3. SCIM 2.0 User Provisioning & Listing
    const scimCreate = await request(app)
      .post("/api/integrations/scim/v2/Users")
      .set("Authorization", "Bearer cms-scim-dev-token")
      .send({
        externalId: "SCIM-FAC-77",
        userName: "scim.prof@campus.edu",
        displayName: "Prof. Meenakshi",
        roles: [{ value: "Faculty" }],
        "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": {
          department: "Physics",
          employeeNumber: "SCIM-FAC-77",
        },
      });
    expect(scimCreate.status).toBe(201);
    expect(scimCreate.body.userName).toBe("scim.prof@campus.edu");

    const scimList = await request(app)
      .get("/api/integrations/scim/v2/Users")
      .set("Authorization", "Bearer cms-scim-dev-token");
    expect(scimList.status).toBe(200);
    expect(scimList.body.schemas).toContain("urn:ietf:params:scim:api:messages:2.0:ListResponse");
    expect(scimList.body.totalResults).toBeGreaterThanOrEqual(8);
  });

  it("enforces SSRF protection, HMAC-SHA256 signing, retries & delivery logs for outbound webhooks", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. SSRF guard rejects localhost/private targetUrl
    const ssrfRes = await request(app)
      .post("/api/integrations/webhooks")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Unsafe Local Hook",
        targetUrl: "http://127.0.0.1:8080/internal",
        events: ["complaint.created"],
      });
    expect(ssrfRes.status).toBe(400);

    // 2. Register valid HTTPS webhook -> returns signing secret once
    const createRes = await request(app)
      .post("/api/integrations/webhooks")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Campus SOC Webhook",
        targetUrl: "https://soc.campus.example.edu/webhook",
        events: ["complaint.created", "webhook.test"],
        retryPolicy: { maxAttempts: 3, backoffMs: 50 },
      });
    expect(createRes.status).toBe(201);
    const webhookId = createRes.body.webhook.webhookId as string;
    const signingSecret = createRes.body.signingSecret as string;
    expect(signingSecret).toMatch(/^whsec_/);

    // 3. Mock transport failing once (500) then succeeding (200) to verify retries + HMAC-SHA256 signature
    let callCount = 0;
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = "";
    setWebhookHttpTransport(async (_url, init) => {
      callCount += 1;
      capturedHeaders = init.headers;
      capturedBody = init.body;
      if (callCount === 1) {
        return { ok: false, status: 503, body: "Transient outage" };
      }
      return { ok: true, status: 200, body: '{"received":true}' };
    });

    const fireRes = await request(app)
      .post(`/api/integrations/webhooks/${webhookId}/test`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(fireRes.status).toBe(200);
    expect(fireRes.body.delivery.status).toBe("delivered");
    expect(fireRes.body.delivery.attempts).toBe(2);

    const sigValid = verifyWebhookSignature(
      signingSecret,
      capturedHeaders["X-CMS-Timestamp"],
      capturedBody,
      capturedHeaders["X-CMS-Signature-256"]
    );
    expect(sigValid).toBe(true);
  });

  it("enforces Public Developer API key scopes, per-key rate limits, usage metrics & OpenAPI SDK generation", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Mint scoped API key with tight rateLimitPerMin=2 and read-only scope
    const mintRes = await request(app)
      .post("/api/integrations/developer/keys")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Analytics Integration Key",
        scopes: ["complaints:read", "analytics:read"],
        rateLimitPerMin: 2,
      });
    expect(mintRes.status).toBe(201);
    const rawKey = mintRes.body.rawKey as string;
    expect(rawKey).toMatch(/^cms_live_/);

    // 2. Call #1 succeeds with X-RateLimit headers
    const listRes = await request(app).get("/api/v1/complaints").set("X-API-Key", rawKey);
    expect(listRes.status).toBe(200);
    expect(listRes.headers["x-ratelimit-limit"]).toBe("2");
    expect(listRes.headers["x-ratelimit-remaining"]).toBe("1");

    // 3. Call #2 to write endpoint denied with 403 (missing complaints:write scope)
    const writeDenied = await request(app)
      .post("/api/v1/complaints")
      .set("X-API-Key", rawKey)
      .send({
        student_name: "API Tester",
        description: "Attempting write without write scope on API key",
      });
    expect(writeDenied.status).toBe(403);

    // 4. Call #3 exceeds 2 req/min rate limit -> 429
    const rateLimited = await request(app).get("/api/v1/stats").set("X-API-Key", rawKey);
    expect(rateLimited.status).toBe(429);

    // 5. Usage dashboard reflects logged requests & 429 count
    const usageRes = await request(app)
      .get("/api/integrations/developer/usage")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.summary.totalRequestsLogged).toBeGreaterThanOrEqual(3);
    expect(usageRes.body.summary.rateLimited429).toBeGreaterThanOrEqual(1);

    // 6. Auto-generated JS & Python SDK snippets from live OpenAPI spec
    const sdkRes = await request(app).get("/api/integrations/developer/sdk-snippets");
    expect(sdkRes.status).toBe(200);
    expect(sdkRes.body.discoveredEndpointCount).toBeGreaterThanOrEqual(10);
    expect(sdkRes.body.snippets.javascript).toContain("CampusCmsClient");
    expect(sdkRes.body.snippets.python).toContain("import requests");
  });

  it("parses inbound emails into tickets, threads replies by ticket ID & In-Reply-To, and suppresses auto-reply loops", async () => {
    // 1. New inbound email creates a ticket
    const email1 = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "cms-email-inbound-dev-secret")
      .send({
        messageId: "<msg-001@student.campus.edu>",
        from: "Aarav Sharma <student@campus.edu>",
        to: "support@campus.edu",
        subject: "Library AC not cooling on 2nd floor",
        text: "The air conditioner in the Library reading hall has stopped cooling since morning.",
      });
    expect(email1.status).toBe(201);
    expect(email1.body.action).toBe("created_ticket");
    const ticketId = email1.body.matchedComplaintId as string;
    expect(ticketId).toMatch(/^(C\d+|CMP-)/);

    // 2. Reply referencing ticket ID in subject threads as comment (no duplicate ticket)
    const countBefore = await Complaint.countDocuments();
    const reply1 = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "cms-email-inbound-dev-secret")
      .send({
        messageId: "<msg-002@student.campus.edu>",
        inReplyTo: "<msg-001@student.campus.edu>",
        from: "student@campus.edu",
        subject: `Re: [${ticketId}] Library AC not cooling on 2nd floor`,
        text: "Update: technician hasn't arrived yet.\nOn Fri, Support wrote:\n> Ticket logged",
      });
    expect(reply1.status).toBe(200);
    expect(reply1.body.action).toBe("threaded_reply");
    expect(reply1.body.matchedComplaintId).toBe(ticketId);
    expect(await Complaint.countDocuments()).toBe(countBefore);

    const updatedTicket = await Complaint.findOne({ complaint_id: ticketId }).lean();
    expect(updatedTicket?.comments.some((c) => c.message.includes("technician hasn't arrived"))).toBe(true);

    // 3. Auto-reply loop suppressed
    const autoReply = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "cms-email-inbound-dev-secret")
      .send({
        messageId: "<msg-auto-003@campus.edu>",
        from: "student@campus.edu",
        subject: "Automatic Reply: Out of office",
        headers: { "Auto-Submitted": "auto-replied" },
        text: "I am currently away.",
      });
    expect(autoReply.status).toBe(200);
    expect(autoReply.body.action).toBe("ignored_auto_reply");

    // 4. IMAP batch sync threads via In-Reply-To even when ticket ID is omitted from subject
    const admin = await loginAs(app, "admin@campus.edu");
    const imapRes = await request(app)
      .post("/api/integrations/email/imap/sync")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        mailbox: "INBOX",
        messages: [
          {
            messageId: "<msg-imap-004@student.campus.edu>",
            inReplyTo: "<msg-001@student.campus.edu>",
            from: "student@campus.edu",
            subject: "Quick follow up from IMAP",
            text: "Cooling partially restored after restart.",
          },
        ],
      });
    expect(imapRes.status).toBe(200);
    expect(imapRes.body.results[0].action).toBe("threaded_reply");
    expect(imapRes.body.results[0].matchedComplaintId).toBe(ticketId);

    // 5. Duplicate Message-ID ignored, HTML-only email stripped, logs fetched, and bad secret rejected
    const dupRes = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "cms-email-inbound-dev-secret")
      .send({
        messageId: "<msg-001@student.campus.edu>",
        from: "student@campus.edu",
        subject: "Library AC duplicate",
        text: "Duplicate delivery",
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.action).toBe("duplicate_message");

    const htmlOnly = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "cms-email-inbound-dev-secret")
      .send({
        messageId: "<msg-html-005@student.campus.edu>",
        from: "student@campus.edu",
        subject: "Broken bench in Classroom 102",
        html: "<p>Wooden bench broken</p><script>alert(1)</script>",
      });
    expect(htmlOnly.status).toBe(201);
    expect(htmlOnly.body.action).toBe("created_ticket");

    const badEmailSecret = await request(app)
      .post("/api/integrations/email/inbound")
      .set("X-Email-Webhook-Secret", "wrong-secret")
      .send({ from: "a@b.com", subject: "Test", text: "Hello" });
    expect(badEmailSecret.status).toBe(401);

    const logsRes = await request(app)
      .get("/api/integrations/email/logs")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.length).toBeGreaterThanOrEqual(4);
  });

  it("covers CSV/scheduled ERP sync, roll-ID collisions, bot simulate/notify, webhook CRUD/dead-letter, and /api/v1 write & key revocation", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. ERP connector CRUD, SSRF block, CSV import with role normalization + roll-ID collision, and scheduled run
    const badConn = await request(app)
      .post("/api/integrations/erp/connectors")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        connectorId: "ERP-BAD-1",
        name: "Unsafe Connector",
        provider: "rest",
        baseUrl: "http://127.0.0.1:9000/erp",
      });
    expect(badConn.status).toBe(400);

    const csvConn = await request(app)
      .post("/api/integrations/erp/connectors")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        connectorId: "ERP-CSV-01",
        name: "Semester CSV Registrar",
        provider: "csv",
        baseUrl: "https://registrar.campus.example.edu/export",
        credential: "csv-secret-token",
      });
    expect(csvConn.status).toBe(201);

    const csvSync = await request(app)
      .post("/api/integrations/erp/connectors/ERP-CSV-01/sync")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        csvContent: [
          "externalId,name,email,role,department,courseCode,courseName,facultyEmail",
          "STU-2026-014,Collision User,other.person@campus.edu,Student,Computer Science,CS101,Intro CS,faculty@campus.edu",
          "FAC-CSV-1,Dr. Rekha,rekha.fac@campus.edu,Faculty,Mathematics,,,",
          "HOD-CSV-1,Dr. Mohan,mohan.hod@campus.edu,HOD,Mathematics,,,",
          "WRD-CSV-1,Ramesh Warden,ramesh.wrd@campus.edu,Warden,Hostel,,,",
          "CRD-CSV-1,Priya Coord,priya.crd@campus.edu,Coordinator,Transport,,,",
          "STU-2026-014,Aarav Sharma Updated,student@campus.edu,Student,Computer Science,CS102,Data Structures,faculty@campus.edu",
        ].join("\n"),
      });
    expect(csvSync.status).toBe(200);
    expect(csvSync.body.run.stats.created).toBeGreaterThanOrEqual(4);
    expect(csvSync.body.run.stats.updated).toBeGreaterThanOrEqual(1);
    expect(
      (csvSync.body.run.conflicts as Array<{ conflictType: string }>).some(
        (c) => c.conflictType === "ROLL_ID_EMAIL_COLLISION"
      )
    ).toBe(true);

    const schedRes = await request(app)
      .post("/api/integrations/erp/run-scheduled")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.executed).toBeGreaterThanOrEqual(1);

    const listErp = await request(app)
      .get("/api/integrations/erp/connectors")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(listErp.status).toBe(200);
    expect(listErp.body.connectors.length).toBeGreaterThanOrEqual(3);

    // 2. Chat bots: status, simulate, Teams HMAC header, Slack url_verification, not-found status & notify subscribers
    const botStatus = await request(app)
      .get("/api/integrations/bots/status")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(botStatus.status).toBe(200);
    expect(botStatus.body.channels).toHaveLength(4);

    const simFile = await request(app)
      .post("/api/integrations/bots/simulate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ channel: "telegram", text: "/file Library printer jammed on floor 1" });
    expect(simFile.status).toBe(200);
    const botTicketId = simFile.body.complaintId as string;

    const notifyRes = await request(app)
      .post(`/api/integrations/bots/notify/${botTicketId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "In Progress", note: "Technician dispatched" });
    expect(notifyRes.status).toBe(200);
    expect(notifyRes.body.notified).toBeGreaterThanOrEqual(1);

    const notFoundStatus = await request(app)
      .post("/api/integrations/bots/simulate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ channel: "slack", text: "/status C99999" });
    expect(notFoundStatus.status).toBe(200);
    expect(notFoundStatus.body.replyText).toContain("not found");

    const slackVerifyBody = JSON.stringify({ type: "url_verification", challenge: "SLACK_CHAL_1" });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig =
      "v0=" +
      crypto.createHmac("sha256", "cms-slack-dev-secret").update(`v0:${ts}:${slackVerifyBody}`).digest("hex");
    const slackChallenge = await request(app)
      .post("/api/integrations/bots/slack/webhook")
      .set("Content-Type", "application/json")
      .set("X-Slack-Request-Timestamp", ts)
      .set("X-Slack-Signature", sig)
      .send(slackVerifyBody);
    expect(slackChallenge.status).toBe(200);
    expect(slackChallenge.body.challenge).toBe("SLACK_CHAL_1");

    const teamsBody = JSON.stringify({
      from: { id: "t-hmac-1", name: "Teams HMAC User" },
      conversation: { id: "t-conv-2" },
      text: "<at>CMSBot</at> /help",
    });
    const teamsHmac = crypto.createHmac("sha256", "cms-teams-dev-secret").update(teamsBody).digest("base64");
    const teamsOk = await request(app)
      .post("/api/integrations/bots/teams/webhook")
      .set("Content-Type", "application/json")
      .set("Authorization", `HMAC ${teamsHmac}`)
      .send(teamsBody);
    expect(teamsOk.status).toBe(200);
    expect(teamsOk.body.intent).toBe("help");

    // 3. Calendar Outlook connect, disconnect & 404 sync when disconnected
    const outConn = await request(app)
      .post("/api/integrations/calendar/connect")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ provider: "outlook", externalCalendarId: "work" });
    expect(outConn.status).toBe(201);

    const discOut = await request(app)
      .delete("/api/integrations/calendar/connect/outlook")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(discOut.status).toBe(200);

    const syncNone = await request(app)
      .post("/api/integrations/calendar/sync")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ provider: "outlook" });
    expect(syncNone.status).toBe(404);

    // 4. Outbound webhook list, patch, dead-letter failure path, verify false & delete
    const hookList = await request(app)
      .get("/api/integrations/webhooks")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(hookList.status).toBe(200);
    const whId = hookList.body.webhooks[0].webhookId as string;

    const patchHook = await request(app)
      .patch(`/api/integrations/webhooks/${whId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ retryPolicy: { maxAttempts: 2, backoffMs: 50 } });
    expect(patchHook.status).toBe(200);

    setWebhookHttpTransport(async () => ({ ok: false, status: 500, body: "Server Down" }));
    const deadFire = await request(app)
      .post(`/api/integrations/webhooks/${whId}/test`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(deadFire.status).toBe(200);
    expect(deadFire.body.delivery.status).toBe("dead_letter");
    expect(deadFire.body.delivery.attempts).toBe(2);
    expect(verifyWebhookSignature("sec", "123", "{}", "sha256=wrong")).toBe(false);

    const delHook = await request(app)
      .delete(`/api/integrations/webhooks/${whId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delHook.status).toBe(200);

    // 5. Public Developer API v1 write complaint, single GET (200 & 404), /me, and key revocation -> 401
    const rwKeyRes = await request(app)
      .post("/api/integrations/developer/keys")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Full RW Key",
        scopes: ["complaints:read", "complaints:write", "analytics:read"],
        rateLimitPerMin: 20,
        expiresInDays: 30,
      });
    expect(rwKeyRes.status).toBe(201);
    const rwKey = rwKeyRes.body.rawKey as string;
    const rwKeyId = rwKeyRes.body.apiKey.keyId as string;

    const meRes = await request(app).get("/api/v1/me").set("Authorization", `ApiKey ${rwKey}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.apiKey.keyId).toBe(rwKeyId);

    const v1Create = await request(app)
      .post("/api/v1/complaints")
      .set("X-API-Key", rwKey)
      .send({
        student_name: "API Student",
        description: "Elevator button stuck on 3rd floor Academic Block",
        location: "Academic Block Lift 2",
      });
    expect(v1Create.status).toBe(201);
    const v1Ticket = v1Create.body.complaint.complaint_id as string;

    const v1Get = await request(app).get(`/api/v1/complaints/${v1Ticket}`).set("X-API-Key", rwKey);
    expect(v1Get.status).toBe(200);
    expect(v1Get.body.complaint.complaint_id).toBe(v1Ticket);

    const v1Miss = await request(app).get("/api/v1/complaints/C999999").set("X-API-Key", rwKey);
    expect(v1Miss.status).toBe(404);

    const v1Stats = await request(app).get("/api/v1/stats").set("X-API-Key", rwKey);
    expect(v1Stats.status).toBe(200);
    expect(v1Stats.body.total).toBeGreaterThanOrEqual(1);

    const revokeRes = await request(app)
      .delete(`/api/integrations/developer/keys/${rwKeyId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await request(app).get("/api/v1/me").set("X-API-Key", rwKey);
    expect(afterRevoke.status).toBe(401);

    const noKey = await request(app).get("/api/v1/me");
    expect(noKey.status).toBe(401);
  });
});
