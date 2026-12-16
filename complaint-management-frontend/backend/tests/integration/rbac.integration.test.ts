import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("RBAC Authorization & Denial Matrix Integration", () => {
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

  it("rejects unauthenticated access (401) across protected endpoints with consistent error format", async () => {
    const protectedCalls = [
      request(app).get("/api/auth/me"),
      request(app).get("/api/auth/sessions"),
      request(app).get("/api/notifications"),
      request(app).get("/api/admin/users"),
      request(app).get("/api/admin/audit-logs"),
      request(app).put("/api/admin/config").send({ retentionDays: 90 }),
      request(app).post("/api/complaints/bulk-status").send({ complaint_ids: ["C001"], status: "Resolved" }),
      request(app).delete("/api/complaints/C001"),
      request(app).get("/api/ops/metrics"),
      request(app).get("/api/ops/backup"),
    ];

    const responses = await Promise.all(protectedCalls);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("AUTH_ERROR");
      expect(Array.isArray(res.body.details)).toBe(true);
    }
  });

  it("denies Student role (403) on staff, HOD, and Administrator endpoints", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const auth = `Bearer ${student.accessToken}`;

    const forbiddenCalls = [
      request(app).get("/api/admin/users").set("Authorization", auth),
      request(app).get("/api/admin/audit-logs").set("Authorization", auth),
      request(app).put("/api/admin/config").set("Authorization", auth).send({ retentionDays: 60 }),
      request(app).post("/api/admin/archive").set("Authorization", auth).send({ retentionDays: 90 }),
      request(app).get("/api/admin/backup").set("Authorization", auth),
      request(app).post("/api/admin/erp-sync").set("Authorization", auth),
      request(app)
        .post("/api/complaints/bulk-status")
        .set("Authorization", auth)
        .send({ complaint_ids: ["C001"], status: "Resolved" }),
      request(app)
        .post("/api/complaints/bulk-delete")
        .set("Authorization", auth)
        .send({ complaint_ids: ["C001"] }),
      request(app).delete("/api/complaints/C001").set("Authorization", auth),
      request(app)
        .post("/api/complaints/C001/approval")
        .set("Authorization", auth)
        .send({ action: "approve" }),
      request(app).post("/api/complaints/C001/esign").set("Authorization", auth).send({}),
      request(app)
        .post("/api/complaints/C001/subtasks")
        .set("Authorization", auth)
        .send({ title: "Unauthorized task" }),
      request(app)
        .post("/api/kb")
        .set("Authorization", auth)
        .send({ title: "Denied", summary: "Denied" }),
      request(app)
        .post("/api/assets")
        .set("Authorization", auth)
        .send({ assetCode: "X-1", name: "Router", location: "Lab" }),
      request(app)
        .post("/api/budgets")
        .set("Authorization", auth)
        .send({ department: "Hostel" }),
      request(app)
        .post("/api/campuses")
        .set("Authorization", auth)
        .send({ campusId: "FAKE", name: "Fake Campus" }),
      request(app).get("/api/ops/metrics").set("Authorization", auth),
      request(app).get("/api/ops/backup").set("Authorization", auth),
    ];

    const responses = await Promise.all(forbiddenCalls);
    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("FORBIDDEN");
    }
  });

  it("enforces role hierarchy (Coordinator denied HOD/Admin actions; Super Admin inherits Admin)", async () => {
    const coord = await loginAs(app, "coord@campus.edu");
    const superAdmin = await loginAs(app, "superadmin@campus.edu");

    // Coordinator cannot approve HOD workflow, apply e-sign, or export DR backup
    await request(app)
      .post("/api/complaints/C001/approval")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ action: "approve" })
      .expect(403);

    await request(app)
      .post("/api/complaints/C001/esign")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ statement: "Unauthorized e-sign" })
      .expect(403);

    await request(app)
      .get("/api/ops/backup")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .expect(403);

    // Super Administrator inherits Administrator privileges
    await request(app)
      .get("/api/ops/backup")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`)
      .expect(200);
  });

  it("enforces ownership boundaries for ticket modification, reopen, survey & parent consent", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const faculty = await loginAs(app, "faculty@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // Student creates ticket
    const created = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ description: "Projector HDMI cable damaged in Lecture Hall 204", location: "LH 204" })
      .expect(201);
    const ticketId = created.body.complaint_id as string;

    // Faculty (non-owner, non-staff) denied update, reopen, and parent-consent
    await request(app)
      .patch(`/api/complaints/${ticketId}`)
      .set("Authorization", `Bearer ${faculty.accessToken}`)
      .send({ description: "Attempted hijack edit" })
      .expect(403);

    await request(app)
      .post(`/api/complaints/${ticketId}/parent-consent`)
      .set("Authorization", `Bearer ${faculty.accessToken}`)
      .send({ enabled: true })
      .expect(403);

    // Resolve ticket, then verify faculty cannot submit survey or reopen
    await request(app)
      .put(`/api/complaints/${ticketId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "Resolved", feedback: "Replaced HDMI cable" })
      .expect(200);

    await request(app)
      .post(`/api/complaints/${ticketId}/survey`)
      .set("Authorization", `Bearer ${faculty.accessToken}`)
      .send({ overall: 1, comment: "Unauthorized rating" })
      .expect(403);

    await request(app)
      .post(`/api/complaints/${ticketId}/reopen`)
      .set("Authorization", `Bearer ${faculty.accessToken}`)
      .send({ reason: "Unauthorized reopen attempt" })
      .expect(403);

    // Unknown API route returns structured 404
    const notFound = await request(app).get("/api/does-not-exist").expect(404);
    expect(notFound.body.success).toBe(false);
    expect(notFound.body.code).toBe("NOT_FOUND");
  });
});
