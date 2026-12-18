import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Complaint, User } from "../../models";
import {
  applyMatchingRules,
  computeDynamicPriority,
  evaluateCondition,
  extractSlaFeatures,
  fitLogisticRegression,
  isWithinShift,
  predictSlaBreach,
} from "../../services/triage";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Advanced Triage API Integration (Clusters, Smart Assign, SLA Risk, Dynamic Priority, Rules & Eval)", () => {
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

  it("clusters near-duplicate water-pipe burst complaints into an Incident Cluster with master ticket and bulk status propagation", async () => {
    const coord = await loginAs(app, "coord@campus.edu");

    // Seed 4 related Hostel Block B water pipe burst complaints
    await Complaint.create([
      {
        complaint_id: "C901",
        student_name: "Student One",
        category: "Hostel",
        department: "Hostel & Residential",
        campus_zone: "Hostel Block B",
        location: "Block B Corridor 2nd Floor",
        description: "Major water pipe burst flooding Hostel Block B second floor corridor",
        priority: "High",
        priority_score: 90,
        status: "Pending",
        upvote_count: 6,
      },
      {
        complaint_id: "C902",
        student_name: "Student Two",
        category: "Hostel",
        department: "Hostel & Residential",
        campus_zone: "Hostel Block B",
        location: "Block B Wing 2",
        description: "Water pipe burst leaking badly in Hostel Block B second floor corridor",
        priority: "High",
        priority_score: 75,
        status: "Pending",
        upvote_count: 2,
      },
      {
        complaint_id: "C903",
        student_name: "Student Three",
        category: "Hostel",
        department: "Hostel & Residential",
        campus_zone: "Hostel Block B",
        location: "Block B Room 208",
        description: "Corridor flooded due to burst water pipe outside Hostel Block B rooms",
        priority: "Medium",
        priority_score: 50,
        status: "Pending",
        upvote_count: 1,
      },
    ]);

    const runRes = await request(app)
      .post("/api/triage/clusters/run")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ similarityThreshold: 0.42, minClusterSize: 2 });

    expect(runRes.status).toBe(200);
    expect(runRes.body.clustersCount).toBeGreaterThanOrEqual(1);

    const pipeCluster = runRes.body.clusters.find((c: { member_ticket_ids: string[] }) =>
      c.member_ticket_ids.includes("C901")
    );
    expect(pipeCluster).toBeDefined();
    expect(pipeCluster.master_ticket_id).toBe("C901");
    expect(pipeCluster.member_ticket_ids).toContain("C902");
    expect(pipeCluster.member_ticket_ids).toContain("C903");

    const listRes = await request(app).get("/api/triage/clusters");
    expect(listRes.status).toBe(200);
    expect(listRes.body.length).toBeGreaterThanOrEqual(1);

    // Bulk propagate Resolved status + feedback to all members in cluster
    const propRes = await request(app)
      .post(`/api/triage/clusters/${pipeCluster.cluster_id}/propagate`)
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({
        status: "Resolved",
        feedback: "Main Block B water riser pipe replaced and tested.",
      });

    expect(propRes.status).toBe(200);
    expect(propRes.body.updatedCount).toBe(pipeCluster.member_ticket_ids.length);
    expect(propRes.body.cluster.status).toBe("Resolved");

    const updatedMembers = await Complaint.find({
      complaint_id: { $in: ["C901", "C902", "C903"] },
    }).lean();
    for (const m of updatedMembers) {
      expect(m.status).toBe("Resolved");
      expect(m.feedback).toContain("Main Block B water riser pipe replaced");
    }

    // 404 on unknown cluster
    const missingRes = await request(app)
      .post("/api/triage/clusters/INC-999/propagate")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ status: "In Progress" });
    expect(missingRes.status).toBe(404);
  });

  it("performs skill, shift, leave & workload-aware auto-assignment with 'Why assigned' explanation", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // Shift helper unit check (day & overnight wrap-around)
    expect(isWithinShift({ startHour: 8, endHour: 18 }, 12)).toBe(true);
    expect(isWithinShift({ startHour: 8, endHour: 18 }, 22)).toBe(false);
    expect(isWithinShift({ startHour: 22, endHour: 6 }, 2)).toBe(true);
    expect(isWithinShift({ startHour: 22, endHour: 6 }, 14)).toBe(false);

    // 1. Hostel water geyser ticket (C001) should pick Vikram Menon (Hostel Manager) during active shift
    const hostelAssign = await request(app)
      .post("/api/triage/assign")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ complaintId: "C001", apply: true, currentHour: 11 });

    expect(hostelAssign.status).toBe(200);
    expect(hostelAssign.body.applied).toBe(true);
    expect(hostelAssign.body.officer.email).toBe("coord@campus.edu");
    expect(hostelAssign.body.explanation.summary).toContain("Vikram Menon");
    expect(hostelAssign.body.explanation.factors).toHaveLength(4);

    // Verify explanation persisted on Complaint
    const persisted = await Complaint.findOne({ complaint_id: "C001" }).lean();
    expect(persisted?.assignment_explanation?.summary).toContain("Vikram Menon");

    // 2. Mark Vikram Menon onLeave via PATCH /api/admin/users/:id -> next hostel ticket avoids him!
    const vikram = await User.findOne({ email: "coord@campus.edu" }).lean();
    expect(vikram).not.toBeNull();
    const leaveRes = await request(app)
      .patch(`/api/admin/users/${String(vikram?._id)}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ onLeave: true, skills: ["hostel", "plumbing"], maxCapacity: 10 });
    expect(leaveRes.status).toBe(200);
    expect(leaveRes.body.onLeave).toBe(true);

    const backupAssign = await request(app)
      .post("/api/triage/assign")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        category: "Hostel",
        description: "Water pipe leak in Hostel Block B bathroom",
        apply: false,
        currentHour: 11,
      });
    expect(backupAssign.status).toBe(200);
    expect(backupAssign.body.applied).toBe(false);
    expect(backupAssign.body.officer.email).not.toBe("coord@campus.edu");

    // 3. IT Wi-Fi query should route to Suresh Babu (IT Support Desk)
    const itAssign = await request(app)
      .post("/api/triage/assign")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        category: "IT & Wi-Fi",
        description: "Campus Wi-Fi router DHCP disconnects in Library",
        apply: false,
        currentHour: 14,
      });
    expect(itAssign.status).toBe(200);
    expect(itAssign.body.officer.email).toBe("itcoord@campus.edu");
  });

  it("predicts SLA breaches via logistic regression, builds At-Risk queue, and dynamically re-scores priorities", async () => {
    const coord = await loginAs(app, "coord@campus.edu");

    const nowMs = Date.now();
    await Complaint.create({
      complaint_id: "C910",
      student_name: "Urgent Student",
      student_email: "student@campus.edu",
      category: "Safety & Ethics",
      description: "Exposed live electrical wire causing electric shock and sparks near hostel stairs",
      priority: "Low",
      priority_score: 12,
      status: "Pending",
      sla_hours: 24,
      sla_due_at: new Date(nowMs + 2 * 3_600_000).toISOString(), // due in 2h
      date_submitted: new Date(nowMs - 22 * 3_600_000).toISOString(),
      upvote_count: 9,
      reopen_count: 1,
    });

    // At-Risk SLA Queue
    const atRiskRes = await request(app)
      .get("/api/triage/at-risk?horizonHours=12&minProbability=0.4")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(atRiskRes.status).toBe(200);
    expect(atRiskRes.body.atRiskCount).toBeGreaterThanOrEqual(1);
    const risky = atRiskRes.body.queue.find((q: { complaint_id: string }) => q.complaint_id === "C910");
    expect(risky).toBeDefined();
    expect(risky.breachProbability).toBeGreaterThanOrEqual(0.5);
    expect(["Critical", "High"]).toContain(risky.riskTier);

    // Train logistic regression model on 20 synthetic historical samples
    const synthetic = Array.from({ length: 20 }, (_, idx) => {
      const overdue = idx % 2 === 0;
      const ticket = {
        priority: overdue ? "High" : "Low",
        status: overdue ? "Pending" : "In Progress",
        sla_hours: 24,
        sla_due_at: new Date(nowMs + (overdue ? -6 : 60) * 3_600_000).toISOString(),
        upvote_count: overdue ? 7 : 1,
        reopen_count: overdue ? 2 : 0,
      };
      return {
        features: extractSlaFeatures(ticket, { nowMs }).features,
        label: (overdue ? 1 : 0) as 0 | 1,
      };
    });
    const fitted = fitLogisticRegression(synthetic);
    expect(fitted.source).toBe("historical_fit");
    const highRiskPred = predictSlaBreach(
      {
        complaint_id: "T-HI",
        priority: "High",
        status: "Pending",
        sla_hours: 24,
        sla_due_at: new Date(nowMs - 4 * 3_600_000).toISOString(),
      },
      { nowMs, model: fitted }
    );
    const lowRiskPred = predictSlaBreach(
      {
        complaint_id: "T-LO",
        priority: "Low",
        status: "In Progress",
        sla_hours: 120,
        sla_due_at: new Date(nowMs + 100 * 3_600_000).toISOString(),
      },
      { nowMs, model: fitted }
    );
    expect(highRiskPred.breachProbability).toBeGreaterThan(lowRiskPred.breachProbability);

    // Dynamic Priority Re-Scoring on C910 (originally Low/12 -> should jump to High >= 60!)
    const rescoreRes = await request(app)
      .post("/api/triage/rescore")
      .set("Authorization", `Bearer ${coord.accessToken}`)
      .send({ complaintId: "C910", apply: true });
    expect(rescoreRes.status).toBe(200);
    expect(rescoreRes.body.rescoredCount).toBe(1);
    expect(rescoreRes.body.results[0].dynamicPriority).toBe("High");
    expect(rescoreRes.body.results[0].dynamicScore).toBeGreaterThanOrEqual(60);
    expect(rescoreRes.body.results[0].breakdown).toHaveLength(6);

    const dynUnit = computeDynamicPriority({
      complaint_id: "U1",
      category: "Hostel",
      description: "Minor desk squeak",
      priority: "Low",
      priority_score: 10,
    });
    expect(dynUnit.breakdown).toHaveLength(6);
  });

  it("manages no-code IF-THEN triage rules, simulates against historical tickets, evaluates models, and enforces RBAC", async () => {
    const student = await loginAs(app, "student@campus.edu");
    const coord = await loginAs(app, "coord@campus.edu");
    const admin = await loginAs(app, "admin@campus.edu");

    // RBAC checks: Student denied across triage endpoints; Coordinator denied creating rules
    expect(
      (await request(app).get("/api/triage/at-risk").set("Authorization", `Bearer ${student.accessToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/triage/evaluate").set("Authorization", `Bearer ${student.accessToken}`)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/triage/rules")
          .set("Authorization", `Bearer ${coord.accessToken}`)
          .send({
            name: "Coord attempt",
            conditions: [{ field: "category", operator: "equals", value: "Hostel" }],
            actions: { setPriority: "High" },
          })
      ).status
    ).toBe(403);

    // List seeded rules
    const listRules = await request(app)
      .get("/api/triage/rules")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(listRules.status).toBe(200);
    expect(listRules.body.length).toBeGreaterThanOrEqual(3);

    // Dry-run test-simulate a draft rule against historical DB tickets
    const simDraft = await request(app)
      .post("/api/triage/rules/simulate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Hostel High-Upvote Simulation",
        matchMode: "ALL",
        conditions: [
          { field: "category", operator: "equals", value: "Hostel" },
          { field: "upvote_count", operator: "gte", value: 2 },
        ],
        actions: { setPriority: "High", escalate: true },
      });
    expect(simDraft.status).toBe(200);
    expect(simDraft.body.totalEvaluated).toBeGreaterThanOrEqual(5);
    expect(simDraft.body.matchedCount).toBeGreaterThanOrEqual(1);
    expect(simDraft.body.matchRatePercent).toBeGreaterThan(0);

    // Create -> Update -> Simulate by ruleId -> Delete
    const createdRule = await request(app)
      .post("/api/triage/rules")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        name: "Library Quiet Study Rule",
        description: "Route library issues mentioning lamp or wifi",
        matchMode: "ANY",
        conditions: [
          { field: "category", operator: "equals", value: "Library" },
          { field: "description", operator: "contains", value: "library" },
        ],
        actions: { setPriority: "Medium", assignTo: "Suresh Babu (IT Support Desk)" },
      });
    expect(createdRule.status).toBe(201);
    const ruleId = createdRule.body.rule_id as string;

    const updatedRule = await request(app)
      .patch(`/api/triage/rules/${ruleId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ enabled: false });
    expect(updatedRule.status).toBe(200);
    expect(updatedRule.body.enabled).toBe(false);

    const simSaved = await request(app)
      .post("/api/triage/rules/simulate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ ruleId });
    expect(simSaved.status).toBe(200);
    expect(simSaved.body.ruleName).toBe("Library Quiet Study Rule");

    const delRule = await request(app)
      .delete(`/api/triage/rules/${ruleId}`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(delRule.status).toBe(200);
    expect(delRule.body.deleted).toBe(true);

    // Rule operator coverage (not_equals, lte, in, applyMatchingRules)
    const sampleTicket = {
      category: "Hostel",
      campus_zone: "Hostel Block B",
      upvote_count: 5,
      is_emergency: false,
      description: "Water pipe leak",
    };
    expect(evaluateCondition({ field: "category", operator: "not_equals", value: "Library" }, sampleTicket)).toBe(true);
    expect(evaluateCondition({ field: "upvote_count", operator: "lte", value: 10 }, sampleTicket)).toBe(true);
    expect(evaluateCondition({ field: "category", operator: "in", value: "Hostel,Canteen" }, sampleTicket)).toBe(true);
    const applied = applyMatchingRules(listRules.body, sampleTicket);
    expect(applied.matchedRuleIds).toContain("RULE-003");
    expect(applied.mergedActions.setPriority).toBe("High");

    // Model Evaluation Endpoint (Precision / Recall / F1 / Confusion Matrix)
    const evalRes = await request(app)
      .get("/api/triage/evaluate?horizonHours=12&threshold=0.5")
      .set("Authorization", `Bearer ${coord.accessToken}`);
    expect(evalRes.status).toBe(200);
    expect(evalRes.body.totalHistoricalTickets).toBeGreaterThanOrEqual(5);
    expect(evalRes.body.slaBreachModel).toHaveProperty("precision");
    expect(evalRes.body.slaBreachModel).toHaveProperty("recall");
    expect(evalRes.body.slaBreachModel).toHaveProperty("f1Score");
    expect(evalRes.body.slaBreachModel.confusionMatrix).toHaveProperty("tp");
    expect(evalRes.body.categoryClassifier).toHaveProperty("macroPrecision");
    expect(evalRes.body.categoryClassifier).toHaveProperty("macroRecall");
    expect(evalRes.body.incidentClustering).toHaveProperty("clustersDetected");
  });
});
