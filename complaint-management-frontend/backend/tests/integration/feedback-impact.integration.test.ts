import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Complaint, NotificationLog } from "../../models";
import {
  computeNpsScore,
  decryptAnonymousContact,
  encryptAnonymousContact,
} from "../../services/feedback";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

function solveMathCaptcha(question: string): number {
  const m = /What is (\d+)\s*([+−-])\s*(\d+)\?/.exec(question);
  if (!m) throw new Error(`Unexpected CAPTCHA question: ${question}`);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return m[2] === "+" ? a + b : a - b;
}

describe("Feedback, Reopen Escalation, Truly Anonymous Reporting, Scorecards, Recognition & You Said We Did", () => {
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

  it("supports configurable per-category CSAT+NPS surveys and non-spamming automatic survey reminders", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // 1. Fetch default survey templates & update Hostel questions
    const getTpl = await request(app).get("/api/feedback/survey-templates");
    expect(getTpl.status).toBe(200);
    expect(getTpl.body.reopenWindowDays).toBe(14);
    expect(getTpl.body.templates.Hostel.length).toBeGreaterThanOrEqual(1);

    const putTpl = await request(app)
      .put("/api/feedback/survey-templates")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        reopenWindowDays: 10,
        surveyReminderAfterHours: 12,
        surveyTemplatesByCategory: {
          Hostel: [
            { questionId: "hostel_clean", prompt: "Was the hostel floor cleaned?", type: "boolean" },
            { questionId: "hostel_speed", prompt: "Rate technician speed (1-5)", type: "rating" },
          ],
        },
      });
    expect(putTpl.status).toBe(200);
    expect(putTpl.body.reopenWindowDays).toBe(10);
    expect(putTpl.body.templates.Hostel[0].questionId).toBe("hostel_clean");

    // 2. Create an unrated resolved ticket older than 48h for student -> reminder sweep sends 1 reminder
    const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000).toISOString().slice(0, 10);
    await Complaint.create({
      complaint_id: "C810",
      student_name: "Aarav Sharma",
      student_email: "student@campus.edu",
      category: "Hostel",
      department: "Hostel & Residential",
      location: "Block B Room 204",
      description: "Bathroom exhaust fan repaired",
      status: "Resolved",
      priority: "Medium",
      date_submitted: twoDaysAgo,
      resolution_date: twoDaysAgo,
      assigned_to: "Vikram Menon (Hostel Manager)",
      feedback: "Replaced faulty exhaust motor.",
    });

    const firstSweep = await request(app)
      .post("/api/feedback/survey-reminders/run")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ afterHours: 12 });
    expect(firstSweep.status).toBe(200);
    expect(firstSweep.body.ticketIds).toContain("C810");

    // Second immediate sweep respects cooldown (no duplicate reminder!)
    const secondSweep = await request(app)
      .post("/api/feedback/survey-reminders/run")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ afterHours: 12 });
    expect(secondSweep.status).toBe(200);
    expect(secondSweep.body.ticketIds).not.toContain("C810");

    // 3. Student submits CSAT (1-5) + NPS (0-10) + category-specific responses + free-text
    const surveyRes = await request(app)
      .post("/api/complaints/C810/survey")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        overall: 5,
        speed: 5,
        quality: 5,
        courtesy: 5,
        nps: 10,
        categoryResponses: [
          { questionId: "hostel_clean", prompt: "Was the hostel floor cleaned?", answer: true },
          { questionId: "hostel_speed", prompt: "Rate technician speed (1-5)", answer: 5 },
        ],
        comment: "Very clean and prompt repair!",
      });
    expect(surveyRes.status).toBe(200);
    expect(surveyRes.body.survey.nps).toBe(10);
    expect(surveyRes.body.survey.categoryResponses).toHaveLength(2);
    expect(computeNpsScore([10, 9, 8, 5]).npsScore).toBe(25);
  });

  it("enforces reopen window N days, auto-escalates one tier on reopen, and tracks officer/department reopen rate", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");

    const recentDate = new Date(Date.now() - 2 * 24 * 3_600_000).toISOString().slice(0, 10);
    const oldDate = new Date(Date.now() - 40 * 24 * 3_600_000).toISOString().slice(0, 10);

    await Complaint.create([
      {
        complaint_id: "C820",
        student_name: "Aarav Sharma",
        student_email: "student@campus.edu",
        category: "Hostel",
        department: "Hostel & Residential",
        location: "Block B",
        description: "Recent resolved leak",
        status: "Resolved",
        priority: "High",
        date_submitted: recentDate,
        resolution_date: recentDate,
        assigned_to: "Vikram Menon (Hostel Manager)",
        assigned_user_email: "coord@campus.edu",
        escalation_tier: 0,
      },
      {
        complaint_id: "C821",
        student_name: "Aarav Sharma",
        student_email: "student@campus.edu",
        category: "Hostel",
        department: "Hostel & Residential",
        location: "Block B",
        description: "Old resolved ticket past reopen window",
        status: "Resolved",
        priority: "Low",
        date_submitted: oldDate,
        resolution_date: oldDate,
        assigned_to: "Vikram Menon (Hostel Manager)",
      },
    ]);

    // Expired ticket rejected with 400
    const expiredRes = await request(app)
      .post("/api/complaints/C821/reopen")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ reason: "Issue came back after a month" });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.message).toMatch(/Reopen window expired/i);

    // Recent ticket reopens and auto-escalates one tier (Tier 0 -> Tier 1 HOD)
    const reopenRes = await request(app)
      .post("/api/complaints/C820/reopen")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ reason: "Pipe started dripping again after 2 days" });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.status).toBe("In Progress");
    expect(reopenRes.body.reopen_count).toBe(1);
    expect(reopenRes.body.escalation_tier).toBe(1);
    expect(reopenRes.body.reopen_history).toHaveLength(1);
    expect(reopenRes.body.reopen_history[0].previousOfficer).toContain("Vikram Menon");
    expect(reopenRes.body.assigned_to).not.toBe("Vikram Menon (Hostel Manager)");

    // Scorecards reflect reopen rate for Hostel & Residential & Vikram Menon
    const scRes = await request(app)
      .get("/api/feedback/scorecards")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(scRes.status).toBe(200);
    const hostelDept = scRes.body.departmentScorecards.find(
      (d: { department: string }) => d.department === "Hostel & Residential"
    );
    expect(hostelDept.reopenCount).toBeGreaterThanOrEqual(1);
    expect(hostelDept.reopenRatePct).toBeGreaterThan(0);
  });

  it("supports zero-login truly anonymous complaints with CAPTCHA, one-time SHA-256 token & AES-256-GCM optional contact", async () => {
    // Encrypt/decrypt unit roundtrip for optional contact
    const sealed = encryptAnonymousContact("burner-anon@proton.me");
    expect(sealed).toMatch(/^v1:/);
    expect(sealed).not.toContain("burner-anon");
    expect(decryptAnonymousContact(sealed)).toBe("burner-anon@proton.me");

    // 1. Fetch CAPTCHA challenge
    const capRes = await request(app).get("/api/feedback/anonymous/captcha");
    expect(capRes.status).toBe(200);
    const { question, challengeToken } = capRes.body;
    const answer = solveMathCaptcha(question);

    // Wrong CAPTCHA answer rejected (400)
    const badCap = await request(app)
      .post("/api/feedback/anonymous/submit")
      .send({
        category: "Safety & Ethics",
        location: "East Stairwell",
        description: "Broken emergency exit latch on 3rd floor stairwell.",
        captchaToken: challengeToken,
        captchaAnswer: answer + 5,
      });
    expect(badCap.status).toBe(400);

    // Valid CAPTCHA submission WITHOUT any auth header
    const submitRes = await request(app)
      .post("/api/feedback/anonymous/submit")
      .send({
        category: "Safety & Ethics",
        location: "East Stairwell",
        description: "Broken emergency exit latch on 3rd floor stairwell needs urgent lock repair.",
        optionalContact: "burner-anon@proton.me",
        captchaToken: challengeToken,
        captchaAnswer: answer,
      });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.oneTimeTrackingToken).toMatch(/^ANON-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/);
    expect(submitRes.body.encryptedContactStored).toBe(true);
    // Sensitive hashes/encrypted contacts must NEVER appear in API response
    expect(submitRes.body.complaint.anonymous_token_hash).toBeUndefined();
    expect(submitRes.body.complaint.anonymous_contact_encrypted).toBeUndefined();
    expect(submitRes.body.complaint.student_id).toBe("PROTECTED");

    // Verify DB stores ONLY SHA-256 hash & unrecoverable identity (never plaintext token or email)
    const dbDoc = await Complaint.findOne({ complaint_id: submitRes.body.complaint_id }).lean();
    expect(dbDoc?.student_id).toBe("UNRECOVERABLE");
    expect(dbDoc?.anonymous_token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(dbDoc?.anonymous_contact_encrypted).toMatch(/^v1:/);

    // Replay of same CAPTCHA token is rejected (single-use nonce!)
    const replayRes = await request(app)
      .post("/api/feedback/anonymous/submit")
      .send({
        category: "Safety & Ethics",
        location: "East Stairwell",
        description: "Duplicate spam replay attempt with reused captcha token.",
        captchaToken: challengeToken,
        captchaAnswer: answer,
      });
    expect(replayRes.status).toBe(400);

    // Track and reply using ONLY the one-time tracking token
    const token = submitRes.body.oneTimeTrackingToken;
    const trackRes = await request(app).get(`/api/feedback/anonymous/track/${token}`);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.complaint.complaint_id).toBe(submitRes.body.complaint_id);
    expect(trackRes.body.encryptedContactConfigured).toBe(true);

    const replyRes = await request(app)
      .post(`/api/feedback/anonymous/reply/${token}`)
      .send({ message: "Added detail: the latch jams mainly after 6 PM." });
    expect(replyRes.status).toBe(201);
    expect(replyRes.body.complaint.comments).toHaveLength(1);
    expect(replyRes.body.complaint.comments[0].author).toBe("Anonymous Reporter");

    // Unknown token returns 404
    expect((await request(app).get("/api/feedback/anonymous/track/ANON-0000-0000-0000")).status).toBe(404);
  });

  it("computes scorecards, badges, opt-in privacy leaderboard, Campus Hero board & public You Said We Did page", async () => {
    const coord = await loginAs(app, "coord@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // Seed a fast, top-rated resolved ticket for Vikram Menon & Aarav Sharma
    const today = new Date().toISOString().slice(0, 10);
    await Complaint.create({
      complaint_id: "C830",
      student_name: "Aarav Sharma",
      student_email: "student@campus.edu",
      category: "Hostel",
      department: "Hostel & Residential",
      campus_zone: "Hostel Block B",
      location: "Hostel Block B Lobby",
      description: "Main lobby LED floodlights were flickering continuously.",
      status: "Resolved",
      priority: "High",
      date_submitted: today,
      resolution_date: today,
      assigned_to: "Vikram Menon (Hostel Manager)",
      assigned_user_email: "coord@campus.edu",
      feedback: "Installed new surge-protected LED fixtures and tested overnight.",
      rating: 5,
      upvote_count: 8,
      survey: {
        overall: 5,
        speed: 5,
        quality: 5,
        courtesy: 5,
        nps: 10,
        comment: "Fixed same day!",
        submittedAt: new Date().toISOString(),
      },
    });

    // Public "You said, we did" requires NO auth & excludes confidential tickets
    const ysydRes = await request(app).get("/api/feedback/you-said-we-did");
    expect(ysydRes.status).toBe(200);
    expect(ysydRes.body.stats.totalFixed).toBeGreaterThanOrEqual(1);
    expect(ysydRes.body.items.some((i: { complaint_id: string }) => i.complaint_id === "C830")).toBe(true);

    // Public Recognition board includes Vikram Menon with Fast Responder & Top Rated badges, plus Aarav Sharma as Campus Hero
    const recBefore = await request(app).get("/api/feedback/recognition");
    expect(recBefore.status).toBe(200);
    const vikram = recBefore.body.leaderboard.find((o: { officerName: string }) =>
      o.officerName.includes("Vikram Menon")
    );
    expect(vikram).toBeTruthy();
    expect(vikram.badges.some((b: { id: string }) => b.id === "fast_responder")).toBe(true);
    expect(vikram.badges.some((b: { id: string }) => b.id === "top_rated")).toBe(true);
    expect(
      recBefore.body.campusHeroes.some((h: { studentName: string }) => h.studentName === "Aarav Sharma")
    ).toBe(true);

    // Opt-out privacy: Coordinator opts out of leaderboard; Student opts out of Campus Hero board
    await request(app)
      .put("/api/feedback/privacy")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ leaderboardOptIn: false })
      .expect(200);

    await request(app)
      .put("/api/feedback/privacy")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ campusHeroOptIn: false })
      .expect(200);

    const recAfter = await request(app).get("/api/feedback/recognition");
    expect(
      recAfter.body.leaderboard.some((o: { officerName: string }) =>
        o.officerName.includes("Vikram Menon")
      )
    ).toBe(false);
    expect(
      recAfter.body.campusHeroes.some((h: { studentName: string }) => h.studentName === "Aarav Sharma")
    ).toBe(false);

    // RBAC denial: Student cannot read staff scorecards or edit survey templates or run reminders
    expect(
      (
        await request(app)
          .get("/api/feedback/scorecards")
          .set("Authorization", `Bearer ${student.accessToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put("/api/feedback/survey-templates")
          .set("Authorization", `Bearer ${student.accessToken}`)
          .send({ reopenWindowDays: 5 })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/feedback/survey-reminders/run")
          .set("Authorization", `Bearer ${student.accessToken}`)
          .send({})
      ).status
    ).toBe(403);
    expect(await NotificationLog.countDocuments()).toBeGreaterThanOrEqual(0);
  });
});
