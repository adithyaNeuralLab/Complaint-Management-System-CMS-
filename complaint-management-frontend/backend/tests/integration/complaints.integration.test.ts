import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { Complaint } from "../../models";
import { runSlaSweep } from "../../services/slaService";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Complaints API Integration (CRUD, Confidential, SLA Escalation, Duplicates, Workflows)", () => {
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

  it("supports full lifecycle: create -> list/filter/track -> comment -> approval -> resolve -> survey -> reopen -> delete", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");
    const hod = await loginAs(app, "hod@campus.edu");

    // 1. Student submits complaint
    const createRes = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        description: "Central Library 2nd floor Wi-Fi access point drops connections repeatedly",
        location: "Central Library 2nd Floor",
        urgency: 4,
        severity: 4,
        impact: 3,
      })
      .expect(201);

    const ticketId = createRes.body.complaint_id as string;
    const trackingToken = createRes.body.tracking_token as string;
    expect(ticketId).toMatch(/^C\d+$/);
    expect(createRes.body.priority).toBe("High");
    expect(createRes.body.status).toBe("Pending");

    // 2. Public tracking by tracking_token redacts student PII
    const trackRes = await request(app).get(`/api/complaints/track/${trackingToken}`).expect(200);
    expect(trackRes.body.complaint_id).toBe(ticketId);
    expect(trackRes.body.student_email).toBe("");

    // 3. List with filters, search & stats
    const listRes = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .query({ mine: "true", search: "Central Library", sortBy: "priority_score", order: "desc" })
      .expect(200);
    expect(listRes.body.some((c: { complaint_id: string }) => c.complaint_id === ticketId)).toBe(true);

    const statsRes = await request(app)
      .get("/api/complaints/stats")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .query({ scope: "mine" })
      .expect(200);
    expect(statsRes.body.total).toBeGreaterThanOrEqual(1);

    // 4. Student comment cannot spoof Administrator role
    const commentRes = await request(app)
      .post(`/api/complaints/${ticketId}/comments`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ message: "Happening again during lab exam prep", role: "Administrator" })
      .expect(201);
    expect(commentRes.body.comments.at(-1).role).toBe("Student");

    // 5. Coordinator requests HOD approval & HOD approves
    const reqApproval = await request(app)
      .post(`/api/complaints/${ticketId}/approval`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ action: "request", targetDepartment: "IT & Network Services", note: "Needs AP replacement" })
      .expect(200);
    expect(reqApproval.body.approval.status).toBe("Pending HOD Approval");

    const approved = await request(app)
      .post(`/api/complaints/${ticketId}/approval`)
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .send({ action: "approve", note: "Approved switch & AP budget" })
      .expect(200);
    expect(approved.body.approval.status).toBe("Approved");

    // 6. Coordinator assigns & resolves
    const inProg = await request(app)
      .patch(`/api/complaints/${ticketId}`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ status: "In Progress", assigned_to: "Suresh Babu (IT Support Desk)" })
      .expect(200);
    expect(inProg.body.status).toBe("In Progress");

    const resolved = await request(app)
      .put(`/api/complaints/${ticketId}`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ status: "Resolved", feedback: "Replaced faulty PoE switch and verified signal." })
      .expect(200);
    expect(resolved.body.status).toBe("Resolved");
    expect(resolved.body.resolution_date).toBeTruthy();

    // 7. Student submits satisfaction survey
    const surveyRes = await request(app)
      .post(`/api/complaints/${ticketId}/survey`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ overall: 5, speed: 5, quality: 5, courtesy: 5, comment: "Fast and effective fix!" })
      .expect(200);
    expect(surveyRes.body.rating).toBe(5);
    expect(surveyRes.body.survey.comment).toBe("Fast and effective fix!");

    // 8. Student reopens ticket
    const reopenRes = await request(app)
      .post(`/api/complaints/${ticketId}/reopen`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ reason: "Packet loss returned near study desk 14" })
      .expect(200);
    expect(reopenRes.body.status).toBe("In Progress");
    expect(reopenRes.body.reopen_count).toBe(1);

    // 9. Staff deletes test ticket
    await request(app)
      .delete(`/api/complaints/${ticketId}`)
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .expect(200);
    await request(app).get(`/api/complaints/track/${ticketId}`).expect(404);
  });

  it("enforces confidential visibility boundaries and anonymous reporter masking", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const faculty = await loginAs(app, "faculty@campus.edu");
    const hod = await loginAs(app, "hod@campus.edu");

    // Confidential complaint created by student
    const confRes = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        is_confidential: true,
        category: "Safety & Ethics",
        description: "Confidential harassment concern near South Corridor stairwell",
        location: "South Corridor",
      })
      .expect(201);
    const confId = confRes.body.complaint_id as string;

    // Anonymous complaint masks student identity from non-admins
    const anonRes = await request(app)
      .post("/api/complaints")
      .send({
        is_anonymous: true,
        description: "Water dispenser filter in Main Canteen needs urgent replacement",
        location: "Main Food Court",
      })
      .expect(201);
    expect(anonRes.body.student_id).toBe("PROTECTED");
    expect(anonRes.body.student_email).toBe("");

    // Unauthenticated list hides confidential ticket
    const guestList = await request(app).get("/api/complaints").expect(200);
    expect(guestList.body.some((c: { complaint_id: string }) => c.complaint_id === confId)).toBe(false);

    // Another non-privileged user (faculty) cannot see student's confidential ticket
    const facultyList = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${faculty.accessToken}`)
      .expect(200);
    expect(facultyList.body.some((c: { complaint_id: string }) => c.complaint_id === confId)).toBe(false);

    // Owner (student) & HOD CAN see confidential ticket
    const ownerList = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .expect(200);
    expect(ownerList.body.some((c: { complaint_id: string }) => c.complaint_id === confId)).toBe(true);

    const hodList = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${hod.accessToken}`)
      .expect(200);
    expect(hodList.body.some((c: { complaint_id: string }) => c.complaint_id === confId)).toBe(true);
  });

  it("detects duplicate complaints and increments upvote (+1) idempotently per voter", async () => {
    const dupRes = await request(app)
      .post("/api/complaints/check-duplicates")
      .send({ description: "Hot water geyser leaking in Hostel Block B bathroom" })
      .expect(200);
    expect(Array.isArray(dupRes.body.matches)).toBe(true);
    expect(dupRes.body.matches.length).toBeGreaterThanOrEqual(1);

    const student = await loginAs(app, "student@campus.edu");
    const targetId = dupRes.body.matches[0].complaint_id as string;

    const firstVote = await request(app)
      .post(`/api/complaints/${targetId}/upvote`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .expect(200);
    const countAfterFirst = firstVote.body.upvote_count as number;

    // Second upvote by same voter does not double-count
    const secondVote = await request(app)
      .post(`/api/complaints/${targetId}/upvote`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .expect(200);
    expect(secondVote.body.upvote_count).toBe(countAfterFirst);
  });

  it("triggers SLA overdue alert and multi-tier auto-escalation via runSlaSweep()", async () => {
    // Insert a pending ticket whose SLA deadline expired 40 hours ago (triggers Level 3 auto-escalation)
    const pastIso = new Date(Date.now() - 40 * 3600 * 1000).toISOString();
    await Complaint.create({
      complaint_id: "C888",
      student_name: "SLA Test Student",
      category: "Hostel",
      department: "Hostel & Residential",
      description: "Plumbing valve burst in hostel wing 3",
      priority: "High",
      status: "Pending",
      assigned_to: "Hostel Manager",
      sla_hours: 24,
      sla_due_at: pastIso,
      is_overdue: false,
      sla_reminded: false,
      history: [],
    });

    await runSlaSweep();

    const updated = await Complaint.findOne({ complaint_id: "C888" }).lean();
    expect(updated?.is_overdue).toBe(true);
    expect(updated?.sla_reminded).toBe(true);
    expect(updated?.status).toBe("Escalated");
    expect(updated?.history.some((h) => h.action.includes("Smart Escalation"))).toBe(true);
  });

  it("supports bulk status updates and bulk deletion for authorized staff", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    const bulkStatusRes = await request(app)
      .post("/api/complaints/bulk-status")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ complaint_ids: ["C001", "C002"], status: "Resolved", feedback: "Resolved in batch" })
      .expect(200);
    expect(bulkStatusRes.body.modifiedCount).toBe(2);

    const bulkDeleteRes = await request(app)
      .post("/api/complaints/bulk-delete")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ complaint_ids: ["C001"] })
      .expect(200);
    expect(bulkDeleteRes.body.deletedCount).toBe(1);
  });
});
