import crypto from "crypto";
import express, { type Request, type Response } from "express";
import { Complaint, IncidentCluster, TriageRule, User } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  atRiskQuerySchema,
  createTriageRuleSchema,
  evaluateQuerySchema,
  propagateClusterSchema,
  rescoreSchema,
  ruleIdParamsSchema,
  runClustersSchema,
  simulateRuleSchema,
  smartAssignSchema,
  updateTriageRuleSchema,
  type AtRiskQueryDto,
  type CreateTriageRuleDto,
  type EvaluateQueryDto,
  type PropagateClusterDto,
  type RescoreDto,
  type RunClustersDto,
  type SimulateRuleDto,
  type SmartAssignDto,
  type UpdateTriageRuleDto,
} from "../schemas/triageSchemas";
import { nowIso, writeAuditLog } from "../services/complaintHelpers";
import {
  buildAtRiskQueue,
  computeDynamicPriority,
  evaluateTriageModels,
  propagateClusterStatus,
  runAndPersistIncidentClustering,
  selectSmartAssignee,
  simulateRuleAgainstHistory,
} from "../services/triage";
import { NotFoundError, ValidationError } from "../utils/errors";
import { authenticateOptional, requireAuth, requireRoles } from "../utils/security";

export const router = express.Router();

// ===============================
// 1. EMBEDDING INCIDENT CLUSTERS
// ===============================

router.get(
  "/clusters",
  requireDatabase,
  authenticateOptional,
  async (_req: Request, res: Response) => {
    const clusters = await IncidentCluster.find({}).sort({ createdAt: -1 }).lean();
    res.json(clusters);
  }
);

router.post(
  "/clusters/run",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(runClustersSchema),
  async (req: Request, res: Response) => {
    const body = req.body as RunClustersDto;
    const clusters = await runAndPersistIncidentClustering({
      similarityThreshold: body.similarityThreshold,
      minClusterSize: body.minClusterSize,
      includeResolved: body.includeResolved,
      actor: req.user?.name || "Triage Engine",
    });
    await writeAuditLog(
      req,
      "INCIDENT_CLUSTERING_RUN",
      "IncidentCluster",
      "batch",
      `Detected ${clusters.length} incident cluster(s) at threshold ${body.similarityThreshold}`
    );
    res.json({
      clustersCount: clusters.length,
      clusters,
    });
  }
);

router.post(
  "/clusters/:clusterId/propagate",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(propagateClusterSchema),
  async (req: Request, res: Response) => {
    const { clusterId } = req.params as { clusterId: string };
    const body = req.body as PropagateClusterDto;
    const result = await propagateClusterStatus({
      clusterId,
      status: body.status,
      feedback: body.feedback,
      actor: req.user?.name || "Coordinator",
    });
    if (!result) {
      throw new NotFoundError(`Incident cluster ${clusterId} not found`);
    }
    await writeAuditLog(
      req,
      "CLUSTER_STATUS_PROPAGATED",
      "IncidentCluster",
      clusterId,
      `Propagated status "${body.status}" to ${result.updatedCount} member ticket(s)`
    );
    res.json(result);
  }
);

// ===============================
// 2. SKILL & WORKLOAD AUTO-ASSIGN
// ===============================

router.post(
  "/assign",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(smartAssignSchema),
  async (req: Request, res: Response) => {
    const body = req.body as SmartAssignDto;
    const targetDoc = body.complaintId
      ? await Complaint.findOne({ complaint_id: body.complaintId })
      : null;

    if (body.complaintId && !targetDoc) {
      throw new NotFoundError(`Complaint ${body.complaintId} not found`);
    }

    const complaintInput = targetDoc
      ? {
          category: targetDoc.category,
          department: targetDoc.department,
          description: targetDoc.description,
          location: targetDoc.location,
          campus_zone: targetDoc.campus_zone,
        }
      : {
          category: body.category || "Other",
          department: body.department || "",
          description: body.description || "",
          location: body.location || "",
          campus_zone: body.campus_zone || "",
        };

    if (!complaintInput.description && !targetDoc) {
      throw new ValidationError("Provide either complaintId or description for smart assignment");
    }

    const [users, openComplaints] = await Promise.all([
      User.find({}, { name: 1, email: 1, role: 1, department: 1, isAvailable: 1, onLeave: 1, skills: 1, shiftHours: 1, maxCapacity: 1 }).lean(),
      Complaint.find({ status: { $ne: "Resolved" }, is_archived: { $ne: true } }, { assigned_to: 1, assigned_user_email: 1, status: 1 }).lean(),
    ]);

    const decision = selectSmartAssignee({
      complaint: complaintInput,
      users,
      openComplaints,
      currentHour: body.currentHour,
    });

    if (!decision) {
      throw new NotFoundError("No eligible officers available for assignment");
    }

    let applied = false;
    if (targetDoc && body.apply) {
      targetDoc.assigned_to = decision.officer.name;
      targetDoc.assigned_user_email = decision.officer.email;
      targetDoc.assignment_explanation = decision.explanation;
      targetDoc.history.push({
        action: "Smart Skill-Aware Assignment",
        status: targetDoc.status,
        note: decision.explanation.summary,
        actor: req.user?.name || "Triage Engine",
        timestamp: nowIso(),
      });
      await targetDoc.save();
      applied = true;
      await writeAuditLog(
        req,
        "SMART_ASSIGNED",
        "Complaint",
        targetDoc.complaint_id,
        decision.explanation.summary
      );
    }

    res.json({
      applied,
      complaintId: targetDoc?.complaint_id || null,
      ...decision,
    });
  }
);

// ===============================
// 3. SLA BREACH PREDICTION ("AT RISK" QUEUE)
// ===============================

router.get(
  "/at-risk",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(atRiskQuerySchema),
  async (req: Request, res: Response) => {
    const query = req.query as unknown as AtRiskQueryDto;
    const [complaints, users] = await Promise.all([
      Complaint.find({ is_archived: { $ne: true } }).lean(),
      User.find({}, { name: 1, maxCapacity: 1 }).lean(),
    ]);

    const result = buildAtRiskQueue({
      complaints,
      users,
      horizonHours: Number(query.horizonHours) || 12,
      minProbability: Number(query.minProbability ?? 0.45),
    });

    res.json(result);
  }
);

// ===============================
// 4. DYNAMIC PRIORITY RE-SCORING
// ===============================

router.post(
  "/rescore",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(rescoreSchema),
  async (req: Request, res: Response) => {
    const body = req.body as RescoreDto;
    const filter = body.complaintId
      ? { complaint_id: body.complaintId }
      : { status: { $ne: "Resolved" }, is_archived: { $ne: true } };

    const targets = await Complaint.find(filter);
    if (body.complaintId && targets.length === 0) {
      throw new NotFoundError(`Complaint ${body.complaintId} not found`);
    }

    const [allTickets, clusters] = await Promise.all([
      Complaint.find({}, { student_email: 1, reporter_user_id: 1 }).lean(),
      IncidentCluster.find({}, { cluster_id: 1, member_ticket_ids: 1 }).lean(),
    ]);

    const reporterCounts = new Map<string, number>();
    for (const t of allTickets) {
      const key = String(t.reporter_user_id || t.student_email || "").toLowerCase();
      if (key) reporterCounts.set(key, (reporterCounts.get(key) || 0) + 1);
    }

    const clusterSizeMap = new Map<string, number>();
    for (const c of clusters) {
      clusterSizeMap.set(c.cluster_id, c.member_ticket_ids.length);
    }

    const results = [];
    const now = nowIso();

    for (const doc of targets) {
      const repKey = String(doc.reporter_user_id || doc.student_email || "").toLowerCase();
      const priorCount = Math.max(0, (reporterCounts.get(repKey) || 1) - 1);
      const clusterSize = doc.cluster_id ? clusterSizeMap.get(doc.cluster_id) || 1 : 1;

      const scored = computeDynamicPriority(doc.toObject(), {
        reporterHistoryCount: priorCount,
        clusterSize,
      });

      if (body.apply) {
        doc.priority_score = scored.dynamicScore;
        doc.priority = scored.dynamicPriority;
        doc.dynamic_priority = {
          score: scored.dynamicScore,
          tier: scored.dynamicPriority,
          rescoredAt: now,
          breakdown: scored.breakdown,
        };
        await doc.save();
      }
      results.push(scored);
    }

    res.json({
      applied: Boolean(body.apply),
      rescoredCount: results.length,
      results,
    });
  }
);

// ===============================
// 5. NO-CODE IF-THEN TRIAGE RULES & SIMULATION
// ===============================

router.get(
  "/rules",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  async (_req: Request, res: Response) => {
    const rules = await TriageRule.find({}).sort({ priorityOrder: 1, createdAt: -1 }).lean();
    res.json(rules);
  }
);

router.post(
  "/rules",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(createTriageRuleSchema),
  async (req: Request, res: Response) => {
    const body = req.body as CreateTriageRuleDto;
    const ruleId = `RULE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const created = await TriageRule.create({
      rule_id: ruleId,
      name: body.name,
      description: body.description,
      enabled: body.enabled,
      priorityOrder: body.priorityOrder,
      matchMode: body.matchMode,
      conditions: body.conditions,
      actions: body.actions,
      createdBy: req.user?.name || "Administrator",
    });
    await writeAuditLog(req, "TRIAGE_RULE_CREATED", "TriageRule", ruleId, `Created rule "${body.name}"`);
    res.status(201).json(created);
  }
);

router.patch(
  "/rules/:ruleId",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(updateTriageRuleSchema),
  async (req: Request, res: Response) => {
    const { ruleId } = req.params as { ruleId: string };
    const body = req.body as UpdateTriageRuleDto;
    const updated = await TriageRule.findOneAndUpdate(
      { rule_id: ruleId },
      { $set: body },
      { returnDocument: "after" }
    );
    if (!updated) {
      throw new NotFoundError(`Triage rule ${ruleId} not found`);
    }
    await writeAuditLog(req, "TRIAGE_RULE_UPDATED", "TriageRule", ruleId, `Updated rule "${updated.name}"`);
    res.json(updated);
  }
);

router.delete(
  "/rules/:ruleId",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(ruleIdParamsSchema),
  async (req: Request, res: Response) => {
    const { ruleId } = req.params as { ruleId: string };
    const deleted = await TriageRule.findOneAndDelete({ rule_id: ruleId });
    if (!deleted) {
      throw new NotFoundError(`Triage rule ${ruleId} not found`);
    }
    await writeAuditLog(req, "TRIAGE_RULE_DELETED", "TriageRule", ruleId, `Deleted rule "${deleted.name}"`);
    res.json({ deleted: true, rule_id: ruleId });
  }
);

router.post(
  "/rules/simulate",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(simulateRuleSchema),
  async (req: Request, res: Response) => {
    const body = req.body as SimulateRuleDto;
    let ruleToTest: {
      name: string;
      matchMode: "ALL" | "ANY";
      conditions: NonNullable<SimulateRuleDto["conditions"]>;
      actions: SimulateRuleDto["actions"];
    };

    if (body.ruleId && !body.conditions) {
      const existing = await TriageRule.findOne({ rule_id: body.ruleId });
      if (!existing) {
        throw new NotFoundError(`Triage rule ${body.ruleId} not found`);
      }
      existing.lastTestedAt = nowIso();
      await existing.save();
      ruleToTest = {
        name: existing.name,
        matchMode: existing.matchMode,
        conditions: existing.conditions,
        actions: existing.actions,
      };
    } else if (body.conditions && body.conditions.length > 0) {
      ruleToTest = {
        name: body.name || "Draft Rule",
        matchMode: body.matchMode || "ALL",
        conditions: body.conditions,
        actions: body.actions || {},
      };
    } else {
      throw new ValidationError("Provide either ruleId or at least one condition to simulate");
    }

    const historical = await Complaint.find({ is_archived: { $ne: true } }).lean();
    const simulation = simulateRuleAgainstHistory(ruleToTest, historical);
    res.json(simulation);
  }
);

// ===============================
// 6. HISTORICAL MODEL EVALUATION
// ===============================

router.get(
  "/evaluate",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(evaluateQuerySchema),
  async (req: Request, res: Response) => {
    const query = req.query as unknown as EvaluateQueryDto;
    const historical = await Complaint.find({}).lean();
    const report = evaluateTriageModels(historical, {
      horizonHours: Number(query.horizonHours) || 12,
      threshold: Number(query.threshold) || 0.5,
    });
    res.json(report);
  }
);
