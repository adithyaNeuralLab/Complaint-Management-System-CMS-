import express, { type Response } from "express";
import { Complaint } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  publicCreateComplaintSchema,
  type PublicCreateComplaintDto,
} from "../schemas/integrationsSchemas";
import { generateNextComplaintId, nowIso, todayDate } from "../services/complaintHelpers";
import {
  dispatchWebhookEvent,
  requireApiKeyScope,
  type ApiKeyAuthenticatedRequest,
} from "../services/integrations";
import { analyzeSentiment, classifyComplaint } from "../utils/nlpEngine";
import { NotFoundError } from "../utils/errors";
import { buildOpenApiSpec } from "../utils/openapi";

const router = express.Router();

router.get("/me", requireDatabase, requireApiKeyScope(), (req: ApiKeyAuthenticatedRequest, res: Response) => {
  res.json({
    apiKey: req.apiKey,
    version: "v1",
  });
});

router.get(
  "/complaints",
  requireDatabase,
  requireApiKeyScope("complaints:read"),
  async (req: ApiKeyAuthenticatedRequest, res: Response) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));

    const filter: Record<string, unknown> = { is_confidential: { $ne: true } };
    if (status) filter.status = status;
    if (category) filter.category = category;

    const complaints = await Complaint.find(filter, {
      complaint_id: 1,
      category: 1,
      department: 1,
      priority: 1,
      status: 1,
      location: 1,
      campus_zone: 1,
      date_submitted: 1,
      sla_due_at: 1,
      assigned_to: 1,
      upvote_count: 1,
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    res.json({ count: complaints.length, complaints });
  }
);

router.get(
  "/complaints/:complaintId",
  requireDatabase,
  requireApiKeyScope("complaints:read"),
  async (req: ApiKeyAuthenticatedRequest, res: Response) => {
    const complaintId = String(req.params.complaintId || "").toUpperCase();
    const complaint = await Complaint.findOne(
      { complaint_id: complaintId, is_confidential: { $ne: true } },
      {
        complaint_id: 1,
        category: 1,
        department: 1,
        priority: 1,
        status: 1,
        description: 1,
        location: 1,
        date_submitted: 1,
        sla_due_at: 1,
        assigned_to: 1,
      }
    ).lean();
    if (!complaint) throw new NotFoundError(`Complaint '${complaintId}' not found`);
    res.json({ complaint });
  }
);

router.post(
  "/complaints",
  requireDatabase,
  requireApiKeyScope("complaints:write"),
  validate({ body: publicCreateComplaintSchema }),
  async (req: ApiKeyAuthenticatedRequest, res: Response) => {
    const body = req.body as PublicCreateComplaintDto;
    const nlp = classifyComplaint(body.description);
    const sentiment = analyzeSentiment(body.description);
    const complaintId = await generateNextComplaintId();

    const created = await Complaint.create({
      complaint_id: complaintId,
      student_name: body.student_name,
      student_id: body.student_id || `API-${req.apiKey!.keyId}`,
      student_email: req.apiKey!.ownerEmail,
      reporter_role: req.apiKey!.ownerRole,
      category: body.category || nlp.suggestedCategory || "Other",
      department: nlp.suggestedDepartment || "General Administration",
      priority: body.priority || nlp.priority || "Medium",
      urgency: nlp.urgency,
      severity: nlp.severity,
      impact: nlp.impact,
      priority_score: nlp.priority_score,
      description: body.description,
      location: body.location || "Public Developer API",
      campus_zone: body.campus_zone || nlp.suggestedZone || "Academic Block",
      status: "Pending",
      date_submitted: todayDate(),
      assigned_to: nlp.suggestedAssignee || "Pending Coordinator Assignment",
      sla_due_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      sentiment: {
        label: sentiment.label,
        score: sentiment.score,
        frustrationLevel: sentiment.frustrationLevel,
        emotionIndicators: sentiment.emotionIndicators,
      },
      history: [
        {
          action: "Filed via Public Developer API v1",
          status: "Pending",
          note: `API Key ${req.apiKey!.keyPrefix}`,
          actor: req.apiKey!.name,
          timestamp: nowIso(),
        },
      ],
    });

    await dispatchWebhookEvent("complaint.created", {
      complaint_id: created.complaint_id,
      category: created.category,
      priority: created.priority,
      source: `api_v1:${req.apiKey!.keyPrefix}`,
    });

    res.status(201).json({
      complaint: {
        complaint_id: created.complaint_id,
        category: created.category,
        priority: created.priority,
        status: created.status,
        sla_due_at: created.sla_due_at,
      },
    });
  }
);

router.get(
  "/stats",
  requireDatabase,
  requireApiKeyScope("analytics:read"),
  async (_req: ApiKeyAuthenticatedRequest, res: Response) => {
    const [total, pending, inProgress, escalated, resolved] = await Promise.all([
      Complaint.countDocuments({ is_confidential: { $ne: true } }),
      Complaint.countDocuments({ status: "Pending", is_confidential: { $ne: true } }),
      Complaint.countDocuments({ status: "In Progress", is_confidential: { $ne: true } }),
      Complaint.countDocuments({ status: "Escalated", is_confidential: { $ne: true } }),
      Complaint.countDocuments({ status: "Resolved", is_confidential: { $ne: true } }),
    ]);
    res.json({ total, pending, inProgress, escalated, resolved });
  }
);

router.get("/openapi.json", (req, res) => {
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  res.json(buildOpenApiSpec(baseUrl));
});

export default router;
