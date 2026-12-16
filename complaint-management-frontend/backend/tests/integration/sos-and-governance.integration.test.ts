import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("SOS, Governance, AI, Upload, KB, Admin & Health API Integration", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("dispatches Emergency SOS with 1h SLA and exposes non-sensitive Public Bulletin", async () => {
    const student = await loginAs(app, "student@campus.edu");

    const sosRes = await request(app)
      .post("/api/sos")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        sos_type: "Medical Emergency",
        location: "Sports Complex Track",
        description: "Student fainted near track lane 4, ambulance needed immediately",
      })
      .expect(201);

    expect(sosRes.body.is_emergency).toBe(true);
    expect(sosRes.body.status).toBe("Escalated");
    expect(sosRes.body.sla_hours).toBe(1);
    expect(sosRes.body.priority_score).toBe(125);

    const bulletinRes = await request(app).get("/api/public/bulletin").expect(200);
    expect(Array.isArray(bulletinRes.body)).toBe(true);
    // Safety & Ethics / SOS records must be excluded from public bulletin
    expect(
      bulletinRes.body.every((item: { category: string }) => item.category !== "Safety & Ethics")
    ).toBe(true);
  });

  it("manages Parent Consent Portal, Subtasks, E-Signature, Evidence Versioning & AI Summary", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const hod = await loginAs(app, "hod@campus.edu");

    // Create student's ticket
    const created = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ description: "Broken desk and flickering tube light in Lab 201", location: "Lab 201" })
      .expect(201);
    const ticketId = created.body.complaint_id as string;

    // Issue Parent Consent Code
    const consentRes = await request(app)
      .post(`/api/complaints/${ticketId}/parent-consent`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ enabled: true })
      .expect(200);
    const accessCode = consentRes.body.parent_access_code as string;
    expect(accessCode).toMatch(/^PAR-/);

    // Parent tracks ticket with valid consent code
    const parentTrack = await request(app)
      .get("/api/parent/track")
      .query({ ticketId, accessCode })
      .expect(200);
    expect(parentTrack.body.complaint_id).toBe(ticketId);

    // Wrong code rejected
    await request(app)
      .get("/api/parent/track")
      .query({ ticketId, accessCode: "PAR-0000" })
      .expect(403);

    // Add & complete subtask
    const subAdded = await request(app)
      .post(`/api/complaints/${ticketId}/subtasks`)
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ title: "Replace LED ballast", assignee: "Technical Staff" })
      .expect(201);
    const subId = subAdded.body.subtasks[0]._id as string;

    const subDone = await request(app)
      .patch(`/api/complaints/${ticketId}/subtasks/${subId}`)
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ status: "Done" })
      .expect(200);
    expect(subDone.body.subtasks[0].status).toBe("Done");

    // Apply digital e-signature
    const esignRes = await request(app)
      .post(`/api/complaints/${ticketId}/esign`)
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ statement: "Approved lab lighting repair expenditure" })
      .expect(200);
    expect(esignRes.body.e_signature.signatureHash).toBeTruthy();
    expect(esignRes.body.approval.status).toBe("Approved");

    // Add versioned evidence
    const evRes = await request(app)
      .post(`/api/complaints/${ticketId}/evidence`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        file: {
          filename: "lab-light.png",
          originalName: "lab-light.png",
          mimeType: "image/png",
          size: 4096,
          url: "/uploads/lab-light.png",
        },
        accessLevel: "internal",
      })
      .expect(201);
    expect(evRes.body.attachments[0].version).toBe(1);

    // Generate AI summary
    const sumRes = await request(app).post(`/api/complaints/${ticketId}/ai-summary`).expect(200);
    expect(sumRes.body.ai_summary).toContain(ticketId);
  });

  it("supports Polls, Appointments, Assets, Budgets, Multi-Campus & Compliance/Evaluation APIs", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // Polls & Suggestions
    const pollRes = await request(app)
      .post("/api/polls")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        type: "poll",
        title: "Preferred Canteen Night Menu?",
        description: "Vote for late evening snack options",
        category: "Canteen",
        options: ["South Indian", "Sandwiches"],
      })
      .expect(201);
    const pollId = pollRes.body._id as string;

    const voted = await request(app)
      .post(`/api/polls/${pollId}/vote`)
      .send({ optionIndex: 1 })
      .expect(200);
    expect(voted.body.options[1].votes).toBe(1);
    await request(app).get("/api/polls").expect(200);

    // Appointments
    const aptRes = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        ticketId: "C001",
        officerName: "Prof. Raghavendra Kulkarni",
        scheduledDate: "2026-12-22",
        timeSlot: "02:30 PM",
        mode: "Video Call",
        agenda: "Discuss recurring hostel water pressure",
      })
      .expect(201);
    const aptId = aptRes.body._id as string;

    const aptUpdated = await request(app)
      .patch(`/api/appointments/${aptId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "Completed", minutes: "Pump pressure increased", actionItems: ["Monitor 48h"] })
      .expect(200);
    expect(aptUpdated.body.status).toBe("Completed");
    await request(app).get("/api/appointments").expect(200);

    // Assets
    const assetRes = await request(app)
      .post("/api/assets")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        assetCode: "AST-TEST-501",
        name: "Smart Interactive Board",
        category: "Classroom",
        location: "Seminar Hall 1",
      })
      .expect(201);
    const assetId = assetRes.body._id as string;

    const assetPatched = await request(app)
      .patch(`/api/assets/${assetId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "Needs Service", notes: "Touch calibration drift" })
      .expect(200);
    expect(assetPatched.body.status).toBe("Needs Service");
    await request(app).get("/api/assets").expect(200);

    // Budgets
    const budgetRes = await request(app)
      .post("/api/budgets")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        department: "Academic Facilities",
        allocatedAmount: 300000,
        spentAmount: 45000,
        ticketId: "C001",
        description: "Q4 AV equipment spares",
      })
      .expect(201);
    expect(budgetRes.body.eSignatureHash).toBeTruthy();
    await request(app).get("/api/budgets").expect(200);

    // Multi-Campus
    const campusRes = await request(app)
      .post("/api/campuses")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ campusId: "EAST-BLR", name: "East Tech Campus", city: "Bengaluru", activeStudents: 1800 })
      .expect(201);
    expect(campusRes.body.some((c: { campusId: string }) => c.campusId === "EAST-BLR")).toBe(true);
    await request(app).get("/api/campuses").expect(200);

    // Compliance & Staff Evaluation
    const compRes = await request(app)
      .get("/api/compliance/report")
      .query({ framework: "NBA" })
      .expect(200);
    expect(compRes.body.framework).toBe("NBA");

    const evalRes = await request(app).get("/api/analytics/evaluation").expect(200);
    expect(Array.isArray(evalRes.body.staffScores)).toBe(true);
  });

  it("covers AI routes, file upload magic bytes, KB, Notifications, Admin Ops & Health probes", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const authHeader = `Bearer ${admin.accessToken}`;

    // AI endpoints
    await request(app)
      .post("/api/ai/classify")
      .send({ description: "Sparking power socket in Hostel Block B" })
      .expect(200);
    await request(app)
      .post("/api/ai/sentiment")
      .send({ text: "This is unacceptable and urgent!" })
      .expect(200);
    await request(app)
      .post("/api/ai/inspect-media")
      .send({ filename: "pipe_leak.jpg", mimeType: "image/jpeg" })
      .expect(200);
    await request(app)
      .post("/api/ai/translate")
      .send({ text: "hostel water", targetLang: "kn" })
      .expect(200);
    await request(app)
      .post("/api/ai/chatbot")
      .send({ message: "Status of C001" })
      .expect(200);
    await request(app).get("/api/ai/predictions").expect(200);

    // File upload valid PNG + spoofed HTML rejection
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const okUpload = await request(app)
      .post("/api/upload")
      .attach("files", pngBuf, { filename: "proof.png", contentType: "image/png" })
      .expect(201);
    const savedPath = path.join(__dirname, "..", "..", "uploads", okUpload.body.files[0].filename);
    if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath);

    await request(app)
      .post("/api/upload")
      .attach("files", Buffer.from("<html><script>alert(1)</script></html>"), {
        filename: "spoof.png",
        contentType: "image/png",
      })
      .expect(400);

    // KB CRUD & helpful vote
    const kbCreated = await request(app)
      .post("/api/kb")
      .set("Authorization", authHeader)
      .send({ title: "Reset Portal Password", summary: "Use self-service OTP", category: "IT & Wi-Fi" })
      .expect(201);
    await request(app).get("/api/kb").query({ q: "portal", category: "IT & Wi-Fi" }).expect(200);
    await request(app).post(`/api/kb/${kbCreated.body._id}/helpful`).expect(200);

    // Notifications
    await request(app).get("/api/notifications").set("Authorization", authHeader).expect(200);
    await request(app).post("/api/notifications/read-all").set("Authorization", authHeader).expect(200);
    await request(app)
      .post("/api/notifications/test")
      .set("Authorization", authHeader)
      .send({ channel: "Email" })
      .expect(200);

    // Admin config, SSRF rejection, users, audit, reports, archive, backup/restore, ERP sync
    await request(app).get("/api/config").expect(200);
    await request(app).get("/api/config").set("Authorization", authHeader).expect(200);
    await request(app)
      .put("/api/admin/config")
      .set("Authorization", authHeader)
      .send({
        retentionDays: 120,
        slaHoursByPriority: { High: 12, Medium: 48, Low: 96 },
        notificationChannels: {
          emailEnabled: true,
          emailWebhookUrl: "https://hooks.campus-alerts.example.com/notify",
        },
      })
      .expect(200);
    await request(app)
      .put("/api/admin/config")
      .set("Authorization", authHeader)
      .send({ notificationChannels: { emailWebhookUrl: "https://127.0.0.1/internal" } })
      .expect(400);

    const usersRes = await request(app).get("/api/admin/users").set("Authorization", authHeader).expect(200);
    const targetUserId = usersRes.body[0].id as string;
    await request(app)
      .patch(`/api/admin/users/${targetUserId}`)
      .set("Authorization", authHeader)
      .send({ isAvailable: true })
      .expect(200);

    await request(app).get("/api/admin/audit-logs").set("Authorization", authHeader).expect(200);
    await request(app).post("/api/admin/reports/run").set("Authorization", authHeader).expect(200);
    await request(app)
      .post("/api/admin/archive")
      .set("Authorization", authHeader)
      .send({ retentionDays: 180 })
      .expect(200);

    const backupRes = await request(app).get("/api/admin/backup").set("Authorization", authHeader).expect(200);
    await request(app)
      .post("/api/admin/restore")
      .set("Authorization", authHeader)
      .send({ complaints: backupRes.body.complaints.slice(0, 1) })
      .expect(200);
    await request(app).post("/api/admin/erp-sync").set("Authorization", authHeader).expect(200);

    // Ops & DR Snapshot
    await request(app).get("/api/ops/metrics").set("Authorization", authHeader).expect(200);
    const drSnap = await request(app).get("/api/ops/backup").set("Authorization", authHeader).expect(200);
    await request(app)
      .post("/api/ops/restore")
      .set("Authorization", authHeader)
      .send(drSnap.body)
      .expect(200);

    // Health probes & OpenAPI docs
    const live = await request(app).get("/api/health/live").expect(200);
    expect(live.body.status).toBe("alive");
    const ready = await request(app).get("/api/health/ready").expect(200);
    expect(ready.body.status).toBe("ready");
    await request(app).get("/health").expect(200);
    await request(app).get("/api/info").expect(200);
    await request(app).get("/api/docs/openapi.json").expect(200);
    await request(app).get("/api/docs").expect(200);
  });
});
