import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LostFoundItem, NotificationLog, StatutoryCase } from "../../models";
import { isEncryptedField } from "../../services/security";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Unified Campus Services Suite (Hostel, Mess, Transport, Lost & Found AI, Statutory Cells & Search)", () => {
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

  it("supports Hostel registry, room-linked maintenance, room-change approval, visitor log & leave passes with parent alert", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const warden = await loginAs(app, "warden@campus.edu");

    // 1. Seeded rooms visible; Student cannot create room (403); Warden can (201)
    const roomsRes = await request(app).get("/api/campus-services/hostel/rooms");
    expect(roomsRes.status).toBe(200);
    expect(roomsRes.body.rooms.length).toBeGreaterThanOrEqual(3);

    const studentCreateRoom = await request(app)
      .post("/api/campus-services/hostel/rooms")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ roomCode: "HB-999", block: "Hostel Block B", capacity: 2 });
    expect(studentCreateRoom.status).toBe(403);

    const wardenCreateRoom = await request(app)
      .post("/api/campus-services/hostel/rooms")
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({ roomCode: "HB-310", block: "Hostel Block B", floor: 3, capacity: 2, amenities: ["Wi-Fi"] });
    expect(wardenCreateRoom.status).toBe(201);

    // 2. Maintenance request linked to room creates a Complaint
    const maintRes = await request(app)
      .post("/api/campus-services/hostel/rooms/HB-204/maintenance")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ description: "Ceiling fan regulator sparking in HB-204", priority: "High" });
    expect(maintRes.status).toBe(201);
    expect(maintRes.body.complaint.category).toBe("Hostel");
    expect(maintRes.body.room.linkedComplaintIds).toContain(maintRes.body.complaint.complaint_id);

    // 3. Room-change request & Warden approval
    const rcReq = await request(app)
      .post("/api/campus-services/hostel/room-changes")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ currentRoom: "HB-204", requestedRoom: "HB-208", reason: "Quiet study wing preference" });
    expect(rcReq.status).toBe(201);

    const rcApprove = await request(app)
      .post(`/api/campus-services/hostel/room-changes/${rcReq.body.request.requestId}/review`)
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({ decision: "Approved", reviewNote: "Approved by Warden" });
    expect(rcApprove.status).toBe(200);
    expect(rcApprove.body.request.status).toBe("Approved");

    // 4. Visitor log check-in & check-out
    const visIn = await request(app)
      .post("/api/campus-services/hostel/visitors")
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({
        block: "Hostel Block B",
        roomCode: "HB-208",
        studentName: "Aarav Sharma",
        visitorName: "Rajesh Sharma",
        relation: "Father",
      });
    expect(visIn.status).toBe(201);

    const visOut = await request(app)
      .post(`/api/campus-services/hostel/visitors/${visIn.body.visitor.visitId}/checkout`)
      .set("Authorization", `Bearer ${warden.accessToken}`);
    expect(visOut.status).toBe(200);
    expect(visOut.body.visitor.checkOutAt).toBeTruthy();

    // 5. Night-Out Leave Pass with automatic parent notification
    const passRes = await request(app)
      .post("/api/campus-services/hostel/leave-passes")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        block: "Hostel Block B",
        roomCode: "HB-208",
        passType: "Night-Out",
        fromDate: "2026-12-26",
        toDate: "2026-12-27",
        destination: "Indiranagar Family Home",
        reason: "Weekend family visit",
        parentEmail: "parent.sharma@campus.edu",
        parentPhone: "+91-98450-11111",
      });
    expect(passRes.status).toBe(201);
    expect(passRes.body.parentNotified).toBe(true);

    const passApprove = await request(app)
      .post(`/api/campus-services/hostel/leave-passes/${passRes.body.pass.passId}/review`)
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({ decision: "Approved", reviewNote: "Verified with parent" });
    expect(passApprove.status).toBe(200);
    expect(passApprove.body.pass.status).toBe("Approved");

    const parentAlerts = await NotificationLog.find({ recipientEmail: "parent.sharma@campus.edu" }).lean();
    expect(parentAlerts.length).toBeGreaterThanOrEqual(2);
  });

  it("supports Mess weekly menu, meal quality ratings, hygiene checklists & vendor trends", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const warden = await loginAs(app, "warden@campus.edu");

    // Student cannot edit menu (403); Warden can (201)
    const studentMenu = await request(app)
      .post("/api/campus-services/mess/menu")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ vendorName: "Annapurna South Mess", dayOfWeek: "Wed", mealType: "Lunch", items: ["Bisi Bele Bath"] });
    expect(studentMenu.status).toBe(403);

    const wardenMenu = await request(app)
      .post("/api/campus-services/mess/menu")
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({
        vendorName: "Annapurna South Mess",
        dayOfWeek: "Wed",
        mealType: "Lunch",
        items: ["Bisi Bele Bath", "Boondi", "Curd Rice"],
        caloriesEstimate: 720,
      });
    expect(wardenMenu.status).toBe(201);

    // Student submits meal rating
    const ratingRes = await request(app)
      .post("/api/campus-services/mess/ratings")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        vendorName: "Annapurna South Mess",
        mealType: "Lunch",
        tasteRating: 5,
        hygieneRating: 5,
        portionRating: 4,
        comment: "Great lunch quality",
      });
    expect(ratingRes.status).toBe(201);

    // Hygiene inspection checklist
    const inspRes = await request(app)
      .post("/api/campus-services/mess/inspections")
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({
        vendorName: "North Campus Dining",
        checklistItems: [
          { item: "FSSAI displayed", passed: true },
          { item: "Water TDS < 150", passed: false, note: "180 ppm" },
          { item: "Hairnets worn", passed: false, note: "2 staff missing" },
        ],
        correctiveAction: "Replace RO cartridge immediately",
      });
    expect(inspRes.status).toBe(201);
    expect(inspRes.body.inspection.status).toBe("Fail");

    // Vendor trends
    const trendsRes = await request(app).get("/api/campus-services/mess/trends");
    expect(trendsRes.status).toBe(200);
    expect(trendsRes.body.vendors.length).toBeGreaterThanOrEqual(2);
  });

  it("supports Transport bus routes, live student delay reports & linked route/vehicle incidents", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");

    const addRoute = await request(app)
      .post("/api/campus-services/transport/routes")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        routeCode: "R-05",
        name: "Electronic City – Campus Express",
        vehicleNumber: "KA-51-A-9901",
        driverName: "Mahesh K",
        stops: ["Electronic City", "Silk Board", "Campus Gate 1"],
      });
    expect(addRoute.status).toBe(201);

    const delayRes = await request(app)
      .post("/api/campus-services/transport/routes/R-05/delay")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ delayMinutes: 18, stopName: "Silk Board", note: "Signal jam" });
    expect(delayRes.status).toBe(201);
    expect(delayRes.body.route.status).toBe("Delayed");
    expect(delayRes.body.route.currentDelayMinutes).toBe(18);

    const incRes = await request(app)
      .post("/api/campus-services/transport/routes/R-05/incidents")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ stopName: "Silk Board", description: "Rear door sensor stuck open", priority: "High" });
    expect(incRes.status).toBe(201);
    expect(incRes.body.complaint.category).toBe("Transport");
    expect(incRes.body.complaint.asset_id).toBe("KA-51-A-9901");
  });

  it("supports Lost & Found photo items, AI matching suggestions, claim verification & auto-expiry", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const warden = await loginAs(app, "warden@campus.edu");

    // AI match between seeded LF-001 (Lost blue backpack) and LF-002 (Found blue backpack)
    const matchRes = await request(app).get("/api/campus-services/lost-found/LF-001/matches");
    expect(matchRes.status).toBe(200);
    expect(matchRes.body.matches.length).toBeGreaterThanOrEqual(1);
    expect(matchRes.body.matches[0].item.itemId).toBe("LF-002");
    expect(matchRes.body.matches[0].confidencePct).toBeGreaterThanOrEqual(50);

    // Post new item, submit claim, verify claim
    const postRes = await request(app)
      .post("/api/campus-services/lost-found")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        type: "Found",
        title: "Silver Casio Scientific Calculator",
        description: "Found silver Casio fx-991EX calculator in Block A lecture hall",
        category: "Electronics",
        location: "Block A · Hall 101",
        photoUrl: "/uploads/calc.jpg",
      });
    expect(postRes.status).toBe(201);
    const itemId = postRes.body.item.itemId as string;

    const claimRes = await request(app)
      .post(`/api/campus-services/lost-found/${itemId}/claim`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ claimProof: "My initials AS are scratched on the back battery cover" });
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.item.status).toBe("Claim Pending");

    // Student cannot verify claim (403); Warden can (200)
    const studentVerify = await request(app)
      .post(`/api/campus-services/lost-found/${itemId}/verify-claim`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ decision: "Approve" });
    expect(studentVerify.status).toBe(403);

    const wardenVerify = await request(app)
      .post(`/api/campus-services/lost-found/${itemId}/verify-claim`)
      .set("Authorization", `Bearer ${warden.accessToken}`)
      .send({ decision: "Approve" });
    expect(wardenVerify.status).toBe(200);
    expect(wardenVerify.body.item.status).toBe("Verified & Returned");

    // Auto-expiry test
    await LostFoundItem.create({
      itemId: "LF-EXPIRED-1",
      type: "Found",
      title: "Old Water Bottle",
      description: "Green steel bottle",
      category: "Bottle",
      location: "Canteen",
      photoUrl: "",
      visualTags: ["bottle"],
      colorTags: ["green"],
      reportedBy: "Staff",
      reporterEmail: "coord@campus.edu",
      status: "Open",
      expiresAt: "2020-01-01T00:00:00.000Z",
    });

    const expRes = await request(app)
      .post("/api/campus-services/lost-found/expire")
      .set("Authorization", `Bearer ${warden.accessToken}`);
    expect(expRes.status).toBe(200);
    expect(expRes.body.expiredCount).toBeGreaterThanOrEqual(1);
  });

  it("enforces strict Anti-Ragging / ICC / SC-ST cell isolation, encryption, evidence vault, timelines & cross-module search", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");
    const warden = await loginAs(app, "warden@campus.edu");
    const committee = await loginAs(app, "committee@campus.edu");

    // 1. Student files confidential Anti-Ragging case
    const fileRes = await request(app)
      .post("/api/campus-services/statutory/cases")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        cellType: "Anti-Ragging",
        incidentDate: "2026-12-22",
        location: "Hostel Block B Corridor",
        respondentDescription: "Senior students from 3rd floor",
        summary: "Confidential report of verbal ragging and forced late-night errands.",
      });
    expect(fileRes.status).toBe(201);
    const caseId = fileRes.body.case.caseId as string;
    expect(fileRes.body.case.mandatoryDeadlines.preliminaryInquiryDueAt).toBeTruthy();

    // Verify encrypted at rest in MongoDB
    const rawCase = await StatutoryCase.findOne({ caseId }).lean();
    expect(isEncryptedField(rawCase?.encryptedSummary)).toBe(true);

    // 2. Strict access control: Warden and even regular Administrator are denied (403)
    const wardenRead = await request(app)
      .get(`/api/campus-services/statutory/cases/${caseId}`)
      .set("Authorization", `Bearer ${warden.accessToken}`);
    expect(wardenRead.status).toBe(403);

    const adminRead = await request(app)
      .get(`/api/campus-services/statutory/cases/${caseId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminRead.status).toBe(403);

    const adminUpdate = await request(app)
      .patch(`/api/campus-services/statutory/cases/${caseId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ status: "Preliminary Inquiry" });
    expect(adminUpdate.status).toBe(403);

    // 3. Dedicated Statutory Committee can inspect decrypted summary, vault evidence, update inquiry & generate compliance report
    const commRead = await request(app)
      .get(`/api/campus-services/statutory/cases/${caseId}`)
      .set("Authorization", `Bearer ${committee.accessToken}`);
    expect(commRead.status).toBe(200);
    expect(commRead.body.case.summary).toContain("verbal ragging");

    const evRes = await request(app)
      .post(`/api/campus-services/statutory/cases/${caseId}/evidence`)
      .set("Authorization", `Bearer ${committee.accessToken}`)
      .send({
        title: "CCTV Corridor Clip & Witness Statement",
        fileUrl: "/uploads/cctv-clip-b2.mp4",
        mimeType: "video/mp4",
        note: "Verified by hostel security desk",
      });
    expect(evRes.status).toBe(201);
    expect(evRes.body.sha256).toHaveLength(64);

    const updRes = await request(app)
      .patch(`/api/campus-services/statutory/cases/${caseId}`)
      .set("Authorization", `Bearer ${committee.accessToken}`)
      .send({
        status: "Hearing Scheduled",
        hearingNote: "Preliminary inquiry completed within 24h UGC mandate.",
      });
    expect(updRes.status).toBe(200);
    expect(updRes.body.case.status).toBe("Hearing Scheduled");

    const repRes = await request(app)
      .get("/api/campus-services/statutory/compliance-report")
      .set("Authorization", `Bearer ${committee.accessToken}`);
    expect(repRes.status).toBe(200);
    expect(repRes.body.piiRedacted).toBe(true);
    expect(repRes.body.totals.totalCases).toBeGreaterThanOrEqual(1);

    // 4. Unified Cross-Module Search (hides Statutory Cases from Student, includes them for Committee)
    const studentSearch = await request(app)
      .get("/api/campus-services/search?q=Block")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(studentSearch.status).toBe(200);
    expect(studentSearch.body.results.some((r: { module: string }) => r.module === "Hostel")).toBe(true);
    expect(studentSearch.body.results.some((r: { module: string }) => r.module === "Statutory Cell")).toBe(false);

    const commSearch = await request(app)
      .get("/api/campus-services/search?q=Anti-Ragging")
      .set("Authorization", `Bearer ${committee.accessToken}`);
    expect(commSearch.status).toBe(200);
    expect(commSearch.body.results.some((r: { module: string }) => r.module === "Statutory Cell")).toBe(true);
  });
});
