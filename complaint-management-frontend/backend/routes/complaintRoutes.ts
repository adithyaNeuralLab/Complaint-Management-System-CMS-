import crypto from "crypto";
import express, { type Request, type Response } from "express";
import { Complaint, NotificationLog, SystemConfig, User, type IComplaint } from "../models";
import { encryptSensitiveComplaintData } from "../services/security";
import { requireDatabase, getSystemConfig } from "../config/db";
import { validate } from "../middleware/validate";
import {
  complaintIdParamsSchema,
  trackParamsSchema,
  checkDuplicatesSchema,
  statsQuerySchema,
  listComplaintsQuerySchema,
  createComplaintSchema,
  bulkStatusSchema,
  bulkDeleteSchema,
  updateComplaintSchema,
  reopenComplaintSchema,
  approvalSchema,
  surveySchema,
  commentSchema,
  type CreateComplaintDto,
  type UpdateComplaintDto,
  type ListComplaintsQueryDto,
  type BulkStatusDto,
  type BulkDeleteDto,
  type ReopenComplaintDto,
  type ApprovalDto,
  type SurveyDto,
  type CommentDto,
} from "../schemas/complaintSchemas";
import {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
  pickBalancedAssignee,
  canViewerAccessConfidential,
  redactComplaintForViewer,
  sortComplaintsNaturally,
  sanitizeAttachments,
} from "../services/complaintHelpers";
import { computeWorkingSlaDueDate } from "../services/slaService";
import {
  AuthError,
  ValidationError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
} from "../utils/errors";
import {
  classifyComplaint,
  computePriorityTier,
  findSimilarComplaints,
  analyzeSentiment,
  summarizeComplaintThread,
} from "../utils/nlpEngine";
import { authenticateOptional, requireAuth, requireRoles } from "../utils/security";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";
import {
  emitToTicketRoom,
  extractMentionedStaff,
  getMentionableStaffDirectory,
  notifyWatchersAndMentions,
  sanitizeCommentMarkdown,
} from "../services/collab";
import { resolveNextEscalationTier } from "../services/feedback";
import { invalidateCacheScope, resolveEffectiveTenantId } from "../services/scale";

const router = express.Router();

router.post(
  "/check-duplicates",
  requireDatabase,
  validate(checkDuplicatesSchema),
  async (req: Request, res: Response) => {
    const { description } = req.body as { description: string };
    const existing = await Complaint.find({ is_archived: { $ne: true } }).lean();
    const matches = findSimilarComplaints(description, existing);
    res.json({ matches });
  }
);

router.get(
  "/track/:ticketId",
  requireDatabase,
  authenticateOptional,
  validate(trackParamsSchema),
  async (req: Request, res: Response) => {
    const key = String(req.params.ticketId).trim();
    const ticket = await Complaint.findOne({
      $or: [
        { complaint_id: new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
        { tracking_token: key },
      ],
    }).lean();

    if (!ticket) {
      throw new NotFoundError("Ticket not found");
    }
    res.json(redactComplaintForViewer(ticket, req.user));
  }
);

router.get(
  "/stats",
  requireDatabase,
  authenticateOptional,
  validate(statsQuerySchema),
  async (req: Request, res: Response) => {
    const scope = (req.query as { scope?: string }).scope;
    const query: Record<string, unknown> = { is_archived: { $ne: true } };
    if (scope === "mine" && req.user) {
      query.$or = [{ reporter_user_id: req.user.sub }, { student_email: req.user.email }];
    }

    const complaints = await Complaint.find(query).lean();
    const byStatus: Record<string, number> = {
      Pending: 0,
      "In Progress": 0,
      Escalated: 0,
      Resolved: 0,
    };
    const byPriority: Record<string, number> = { High: 0, Medium: 0, Low: 0 };
    const byCategory: Record<string, number> = {};
    let overdueCount = 0;
    let resolutionDaysSum = 0;
    let resolutionCount = 0;
    let ratingSum = 0;
    let ratingCount = 0;

    for (const c of complaints) {
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      byPriority[c.priority] = (byPriority[c.priority] || 0) + 1;
      byCategory[c.category] = (byCategory[c.category] || 0) + 1;
      if (c.is_overdue && c.status !== "Resolved") overdueCount += 1;

      if (c.status === "Resolved" && c.date_submitted && c.resolution_date) {
        const start = Date.parse(c.date_submitted);
        const end = Date.parse(c.resolution_date);
        if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
          resolutionDaysSum += (end - start) / (1000 * 60 * 60 * 24);
          resolutionCount += 1;
        }
      }
      const rVal = c.survey?.overall ?? c.rating;
      if (typeof rVal === "number" && rVal >= 1 && rVal <= 5) {
        ratingSum += rVal;
        ratingCount += 1;
      }
    }

    res.json({
      total: complaints.length,
      byStatus,
      byPriority,
      byCategory,
      overdueCount,
      avgResolutionDays:
        resolutionCount > 0 ? Number((resolutionDaysSum / resolutionCount).toFixed(1)) : 0,
      avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null,
      ratingCount,
    });
  }
);

router.get(
  "/",
  requireDatabase,
  authenticateOptional,
  validate(listComplaintsQuerySchema),
  async (req: Request, res: Response) => {
    const {
      status,
      priority,
      category,
      department,
      search,
      sortBy,
      order,
      includeArchived,
      mine,
    } = req.query as ListComplaintsQueryDto;

    const tenantId = resolveEffectiveTenantId(req);
    const query: Record<string, unknown> = { tenantId };
    if (includeArchived !== "true") {
      query.is_archived = { $ne: true };
    }
    if (status && status !== "All") query.status = status;
    if (priority && priority !== "All") query.priority = priority;
    if (category && category !== "All") query.category = category;
    if (department && department !== "All") query.department = department;

    if (mine === "true" && req.user) {
      query.$or = [{ reporter_user_id: req.user.sub }, { student_email: req.user.email }];
    }

    if (search && String(search).trim()) {
      const cappedSearch = String(search).trim().slice(0, 100);
      const escaped = cappedSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const searchCond = [
        { complaint_id: regex },
        { student_name: regex },
        { student_id: regex },
        { category: regex },
        { department: regex },
        { description: regex },
        { assigned_to: regex },
        { location: regex },
        { campus_zone: regex },
      ];
      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: searchCond }];
        delete query.$or;
      } else {
        query.$or = searchCond;
      }
    }

    const complaints = await Complaint.find(query).lean();
    const visible = complaints.filter((c) => canViewerAccessConfidential(c, req.user));
    const redacted = visible.map((c) => redactComplaintForViewer(c, req.user));
    const sorted = sortComplaintsNaturally(
      redacted,
      sortBy || "complaint_id",
      order || "asc"
    );

    res.json(sorted);
  }
);

router.post(
  "/",
  requireDatabase,
  authenticateOptional,
  validate(createComplaintSchema),
  async (req: Request, res: Response) => {
    const body = req.body as CreateComplaintDto;
    const isAnonymous = Boolean(body.is_anonymous);
    const studentName = isAnonymous
      ? `Anonymous Reporter #${Math.floor(1000 + Math.random() * 9000)}`
      : String(body.student_name || req.user?.name || "").trim();

    if (!studentName) {
      throw new ValidationError("Reporter name is required", [
        { field: "body.student_name", message: "Reporter name is required when not anonymous" },
      ]);
    }

    const cfg = await getSystemConfig();
    const aiResult = classifyComplaint(body.description, body.location);

    const category = body.category || aiResult.suggestedCategory || "Other";
    const deptSpec = (cfg.departments || []).find((d) => d.category === category);
    const department = body.department || deptSpec?.name || aiResult.suggestedDepartment;

    const matrix = computePriorityTier(
      body.urgency ?? aiResult.urgency,
      body.severity ?? aiResult.severity,
      body.impact ?? aiResult.impact
    );
    const priority =
      body.priority && ["High", "Medium", "Low"].includes(body.priority)
        ? body.priority
        : matrix.priority;

    const slaHours = cfg.slaHoursByPriority?.[priority] || 72;
    const submittedIso = nowIso();
    const slaDueAt = computeWorkingSlaDueDate(Date.now(), slaHours, cfg.workingDays, cfg.holidays);
    const sentiment = analyzeSentiment(body.description || "");
    const cleanAttachments = sanitizeAttachments(body.attachments);
    const mediaTags = Array.from(
      new Set(cleanAttachments.flatMap((att) => att.aiMediaTags || []))
    );
    const parentConsentEnabled = Boolean(body.parent_consent_enabled);
    const parentAccessCode = parentConsentEnabled
      ? `PAR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`
      : "";

    const finalId =
      body.complaint_id && String(body.complaint_id).trim()
        ? String(body.complaint_id).trim()
        : await generateNextComplaintId();

    const duplicate = await Complaint.findOne({ complaint_id: finalId }).lean();
    if (duplicate) {
      throw new ConflictError(`Complaint ID ${finalId} already exists`, [
        { field: "body.complaint_id", message: `Complaint ID ${finalId} is already in use` },
      ]);
    }

    let assignedTo = body.assigned_to ? String(body.assigned_to).trim() : "";
    let assignedEmail = "";
    if (!assignedTo || body.auto_balance) {
      const balanced = await pickBalancedAssignee(department, category, cfg);
      assignedTo = balanced.assigned_to;
      assignedEmail = balanced.assigned_user_email;
    }

    const trackingToken = `TRK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const complaintPayload = encryptSensitiveComplaintData<Partial<IComplaint>>({
      complaint_id: finalId,
      tracking_token: trackingToken,
      reporter_user_id: req.user?.sub || "",
      reporter_role: req.user?.role || "Student",
      is_anonymous: isAnonymous,
      anon_alias: isAnonymous ? studentName : "",
      is_emergency: Boolean(body.is_emergency),
      sos_type: String(body.sos_type || ""),
      is_confidential: Boolean(body.is_confidential),
      tenantId: resolveEffectiveTenantId(req),
      campusId: String(body.campusId || "MAIN-BLR"),
      parent_consent_enabled: parentConsentEnabled,
      parent_access_code: parentAccessCode,
      asset_id: String(body.asset_id || ""),
      estimated_cost: Math.max(0, Number(body.estimated_cost) || 0),
      student_name: studentName,
      student_id: isAnonymous ? "PROTECTED" : String(body.student_id || "").trim(),
      student_email: isAnonymous
        ? ""
        : String(body.student_email || req.user?.email || "").trim(),
      student_phone: isAnonymous ? "" : String(body.student_phone || "").trim(),
      category,
      department,
      campus_zone: body.campus_zone || deptSpec?.zone || aiResult.suggestedZone,
      location: String(body.location || "").trim(),
      description: body.description,
      urgency: matrix.urgency,
      severity: matrix.severity,
      impact: matrix.impact,
      priority_score: matrix.priority_score,
      priority,
      status: "Pending",
      assigned_to: assignedTo,
      assigned_user_email: assignedEmail,
      date_submitted: body.date_submitted || todayDate(),
      sla_hours: slaHours,
      sla_due_at: slaDueAt,
      is_overdue: false,
      ai_classification: {
        suggestedCategory: aiResult.suggestedCategory,
        confidence: aiResult.confidence,
        keywords: aiResult.keywords,
      },
      sentiment,
      ai_media_findings: mediaTags,
      ai_summary: summarizeComplaintThread({
        complaint_id: finalId,
        category,
        priority,
        status: "Pending",
        location: String(body.location || "").trim(),
        campus_zone: body.campus_zone || deptSpec?.zone || aiResult.suggestedZone,
        description: body.description,
        sla_hours: slaHours,
        sentiment,
      }),
      attachments: cleanAttachments,
      approval: {
        required: matrix.priority_score >= 80,
        status: matrix.priority_score >= 80 ? "Pending HOD Approval" : "None",
        requestedBy: matrix.priority_score >= 80 ? "Auto-Triage Policy" : "",
        targetDepartment: department,
        note:
          matrix.priority_score >= 80
            ? "Critical priority score >= 80 automatically queued for HOD oversight."
            : "",
        updatedAt: submittedIso,
      },
      history: [
        {
          action: isAnonymous ? "Submitted (Anonymous)" : "Submitted",
          status: "Pending",
          note: `Assigned to ${assignedTo} (${department}). SLA deadline: ${slaHours}h.`,
          actor: isAnonymous ? "Anonymous Reporter" : studentName,
          timestamp: submittedIso,
        },
      ],
      comments: [],
    });

    const complaint = await Complaint.create(complaintPayload);
    await invalidateCacheScope("analytics", complaint.tenantId || "default");

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "SUBMITTED",
      ticketId: finalId,
      subject: `New Complaint ${finalId} (${priority} · ${category})`,
      message: `${isAnonymous ? "Anonymous reporter" : studentName} logged a ${priority} priority ${category} complaint assigned to ${assignedTo}.`,
      recipientEmail: isAnonymous ? assignedEmail : body.student_email || assignedEmail,
      recipientPhone: body.student_phone || "",
      recipientRole: "Department Coordinator",
    });

    await writeAuditLog(
      req,
      "COMPLAINT_CREATED",
      "Complaint",
      finalId,
      `Category=${category}, Priority=${priority}, Anonymous=${isAnonymous}`
    );

    const payload = redactComplaintForViewer(complaint.toObject(), req.user);
    broadcastEvent("complaint_created", redactComplaintForViewer(complaint.toObject(), null));
    res.status(201).json(payload);
  }
);

router.post(
  "/bulk-status",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(bulkStatusSchema),
  async (req: Request, res: Response) => {
    const { complaint_ids: cleanIds, status, feedback } = req.body as BulkStatusDto;
    const updateSet: Record<string, unknown> = { status };
    if (status === "Resolved") {
      updateSet.resolution_date = todayDate();
      updateSet.is_overdue = false;
      updateSet.feedback = (feedback && feedback.trim()) || "Issue resolved via bulk update.";
    } else {
      updateSet.resolution_date = null;
    }

    const result = await Complaint.updateMany(
      { complaint_id: { $in: cleanIds } },
      {
        $set: updateSet,
        $push: {
          history: {
            action: `Status updated to ${status}`,
            status,
            note: `Bulk status update by ${req.user?.name || "Staff"}.`,
            actor: req.user?.name || "Staff",
            timestamp: nowIso(),
          },
        },
      }
    );

    broadcastEvent("bulk_refresh", { complaint_ids: cleanIds, status });
    res.json({
      message: `Updated ${result.modifiedCount} complaint(s) to ${status}`,
      modifiedCount: result.modifiedCount,
    });
  }
);

router.post(
  "/bulk-delete",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(bulkDeleteSchema),
  async (req: Request, res: Response) => {
    const { complaint_ids: cleanIds } = req.body as BulkDeleteDto;
    const result = await Complaint.deleteMany({
      complaint_id: { $in: cleanIds },
    });
    await writeAuditLog(req, "COMPLAINT_BULK_DELETE", "Complaint", cleanIds.join(","));
    broadcastEvent("bulk_refresh", { deleted: cleanIds });
    res.json({
      message: `Deleted ${result.deletedCount} complaint(s)`,
      deletedCount: result.deletedCount,
    });
  }
);

async function handleUpdateComplaint(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new AuthError();
  const complaintId = String(req.params.complaint_id);
  const existing = await Complaint.findOne({ complaint_id: complaintId });
  if (!existing) {
    throw new NotFoundError("Complaint not found");
  }

  const isStaff = ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    req.user.role
  );
  const isOwner =
    (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
    (existing.student_email &&
      req.user.email &&
      existing.student_email.toLowerCase() === req.user.email.toLowerCase());

  if (!isStaff && !isOwner) {
    throw new ForbiddenError(
      "Forbidden: only assigned staff or the complaint owner can modify this ticket"
    );
  }

  const staffAllowedFields = [
    "category",
    "department",
    "campus_zone",
    "location",
    "description",
    "urgency",
    "severity",
    "impact",
    "priority_score",
    "priority",
    "status",
    "assigned_to",
    "resolution_date",
    "feedback",
    "rating",
    "attachments",
  ] as const;
  const ownerAllowedFields =
    existing.status === "Pending"
      ? (["description", "location", "campus_zone"] as const)
      : existing.status === "Resolved"
        ? (["rating"] as const)
        : ([] as const);

  const body = req.body as UpdateComplaintDto & Record<string, unknown>;

  // Optimistic concurrency control: reject stale concurrent edits with HTTP 409 + serverState
  const currentVersion = Number(existing.version ?? 1);
  if (body.expected_version !== undefined && Number(body.expected_version) !== currentVersion) {
    res.status(409).json({
      success: false,
      code: "CONFLICT",
      message: `Edit conflict: ticket ${complaintId} was modified by another officer (expected v${body.expected_version}, current v${currentVersion}).`,
      details: [
        {
          field: "body.expected_version",
          message: `Stale version ${body.expected_version}; latest version is ${currentVersion}`,
          code: "VERSION_CONFLICT",
        },
      ],
      serverState: redactComplaintForViewer(existing, req.user),
    });
    return;
  }

  const allowedFields: ReadonlyArray<string> = isStaff ? staffAllowedFields : ownerAllowedFields;
  const updates: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (Object.hasOwn(body, field) && body[field] !== undefined) {
      updates[field] =
        field === "attachments" ? sanitizeAttachments(body[field]) : body[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new ForbiddenError(
      "Forbidden: no permitted fields to update for your role and ticket status"
    );
  }

  if (
    Object.hasOwn(updates, "urgency") ||
    Object.hasOwn(updates, "severity") ||
    Object.hasOwn(updates, "impact")
  ) {
    const matrix = computePriorityTier(
      (updates.urgency as number | undefined) ?? existing.urgency,
      (updates.severity as number | undefined) ?? existing.severity,
      (updates.impact as number | undefined) ?? existing.impact
    );
    updates.urgency = matrix.urgency;
    updates.severity = matrix.severity;
    updates.impact = matrix.impact;
    updates.priority_score = matrix.priority_score;
    if (!Object.hasOwn(updates, "priority")) {
      updates.priority = matrix.priority;
    }
  }

  const actor = req.user.name || body.actor || "Staff";
  const historyEntries: Array<{
    action: string;
    status: string;
    note: string;
    actor: string;
    timestamp: string;
  }> = [];

  if (typeof updates.status === "string" && updates.status !== existing.status) {
    if (updates.status === "Resolved") {
      updates.resolution_date = updates.resolution_date || todayDate();
      updates.is_overdue = false;
    } else {
      updates.resolution_date = null;
    }
    historyEntries.push({
      action: `Status changed: ${existing.status} → ${updates.status}`,
      status: updates.status,
      note: String(updates.feedback || `Moved to ${updates.status}.`),
      actor,
      timestamp: nowIso(),
    });
  }

  if (typeof updates.assigned_to === "string" && updates.assigned_to !== existing.assigned_to) {
    historyEntries.push({
      action: "Reassigned",
      status: String(updates.status || existing.status),
      note: `Assigned from ${existing.assigned_to || "Unassigned"} to ${updates.assigned_to}.`,
      actor,
      timestamp: nowIso(),
    });
  }

  if (typeof updates.rating === "number" && updates.rating !== existing.rating) {
    historyEntries.push({
      action: "Satisfaction Rated",
      status: existing.status,
      note: `Rated ${updates.rating}/5 stars.`,
      actor: existing.is_anonymous ? "Anonymous Reporter" : existing.student_name,
      timestamp: nowIso(),
    });
  }

  const updateOps: Record<string, unknown> = { $set: updates, $inc: { version: 1 } };
  if (historyEntries.length > 0) {
    updateOps.$push = { history: { $each: historyEntries } };
  }

  const updated = await Complaint.findOneAndUpdate({ complaint_id: complaintId }, updateOps, {
    returnDocument: "after",
  });
  if (!updated) throw new NotFoundError("Complaint not found");

  if (typeof updates.status === "string" && updates.status !== existing.status) {
    const eventMap: Record<string, string> = {
      Escalated: "ESCALATED",
      Resolved: "RESOLVED",
    };
    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: eventMap[updates.status] || "STATUS_CHANGED",
      ticketId: updated.complaint_id,
      subject: `Ticket ${updated.complaint_id} is now ${updated.status}`,
      message: `${updated.complaint_id} (${updated.category}) status updated to ${updated.status} by ${actor}.`,
      recipientEmail: updated.student_email || "",
      recipientPhone: updated.student_phone || "",
      recipientRole: "Student",
    });

    await notifyWatchersAndMentions({
      complaint: updated,
      actorUserId: req.user.sub,
      actorName: actor,
      trigger: "status_change",
    });
  }

  await writeAuditLog(
    req,
    "COMPLAINT_UPDATED",
    "Complaint",
    updated.complaint_id,
    `Fields: ${Object.keys(updates).join(", ")}`
  );

  const payload = redactComplaintForViewer(updated.toObject(), req.user);
  const publicRedacted = redactComplaintForViewer(updated.toObject(), null);
  broadcastEvent("complaint_updated", publicRedacted);
  emitToTicketRoom(
    updated.complaint_id,
    "ticket:updated",
    {
      ticketId: updated.complaint_id,
      version: updated.version ?? 1,
      updatedBy: actor,
      updatedFields: Object.keys(updates),
      ticket: publicRedacted,
    },
    { mirrorSse: false }
  );
  res.json(payload);
}

router.put(
  "/:complaint_id",
  requireDatabase,
  requireAuth,
  validate(updateComplaintSchema),
  handleUpdateComplaint
);
router.patch(
  "/:complaint_id",
  requireDatabase,
  requireAuth,
  validate(updateComplaintSchema),
  handleUpdateComplaint
);

router.post(
  "/:complaint_id/reopen",
  requireDatabase,
  requireAuth,
  validate(reopenComplaintSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const existing = await Complaint.findOne({ complaint_id: complaintId }).lean();
    if (!existing) throw new NotFoundError("Complaint not found");

    const isStaff = [
      "Department Coordinator",
      "HOD",
      "Administrator",
      "Super Administrator",
    ].includes(req.user.role);
    const isOwner =
      (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
      (existing.student_email &&
        req.user.email &&
        existing.student_email.toLowerCase() === req.user.email.toLowerCase());
    if (!isStaff && !isOwner) {
      throw new ForbiddenError("Forbidden: only the reporter or staff can reopen this ticket");
    }

    const { reason, overrideWindow } = req.body as ReopenComplaintDto;
    const config = await getSystemConfig();
    const reopenWindowDays = Number(config.reopenWindowDays ?? 14);

    if (existing.resolution_date && !(isStaff && overrideWindow)) {
      const resolvedMs = new Date(existing.resolution_date).getTime();
      if (Number.isFinite(resolvedMs)) {
        const ageDays = (Date.now() - resolvedMs) / (24 * 3_600_000);
        if (ageDays > reopenWindowDays) {
          throw new ValidationError(
            `Reopen window expired: tickets can only be reopened within ${reopenWindowDays} days of resolution.`
          );
        }
      }
    }

    // Auto-escalate one tier on reopen (Coordinator -> HOD -> Administrator -> Super Admin)
    const users = await User.find({}).lean();
    const currentTier = Number(existing.escalation_tier ?? 0);
    const escalation = resolveNextEscalationTier(currentTier, existing.department, users);
    const previousOfficer = existing.assigned_to || "Unassigned";
    const actor = req.user.name || "Student";
    const ts = nowIso();

    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: complaintId },
      {
        $set: {
          status: "In Progress",
          resolution_date: null,
          escalation_tier: escalation.nextTier,
          assigned_to: escalation.officerName,
          assigned_user_email: escalation.officerEmail,
        },
        $inc: { reopen_count: 1, version: 1 },
        $push: {
          reopen_history: {
            reopenedBy: actor,
            reason,
            reopenedAt: ts,
            previousOfficer,
            escalatedToOfficer: escalation.officerName,
            escalationTier: escalation.nextTier,
          },
          history: {
            action: `Complaint Reopened & Auto-Escalated (Tier ${escalation.nextTier} · ${escalation.roleLabel})`,
            status: "In Progress",
            note: `${reason} — Escalated from ${previousOfficer} to ${escalation.officerName}.`,
            actor,
            timestamp: ts,
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Complaint not found");

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "REOPENED",
      ticketId: updated.complaint_id,
      subject: `Complaint Reopened & Escalated (Tier ${escalation.nextTier}): ${updated.complaint_id}`,
      message: `${actor} reopened ${updated.complaint_id} (auto-escalated from ${previousOfficer} to ${escalation.officerName}): ${reason}`,
      recipientEmail: escalation.officerEmail || "coord@campus.edu",
      recipientRole: "Department Coordinator",
    });

    const payload = redactComplaintForViewer(updated.toObject(), req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated.toObject(), null));
    res.json(payload);
  }
);

router.post(
  "/:complaint_id/upvote",
  requireDatabase,
  authenticateOptional,
  validate(complaintIdParamsSchema),
  async (req: Request, res: Response) => {
    const complaintId = String(req.params.complaint_id);
    const voter = req.user?.email || req.ip || "guest";
    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");

    const upvoters = complaint.upvoted_by || [];
    if (!upvoters.includes(voter)) {
      upvoters.push(voter);
      complaint.upvoted_by = upvoters;
      complaint.upvote_count = (complaint.upvote_count || 1) + 1;
      await complaint.save();
    }

    const payload = redactComplaintForViewer(complaint.toObject(), req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(complaint.toObject(), null));
    res.json(payload);
  }
);

router.post(
  "/:complaint_id/approval",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(approvalSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const { action, targetDepartment, note } = req.body as ApprovalDto;
    const complaint = await Complaint.findOne({ complaint_id: complaintId });
    if (!complaint) throw new NotFoundError("Complaint not found");

    const actor = req.user.name || "HOD / Coordinator";
    const ts = nowIso();

    if (action === "request") {
      const approvalNote =
        note || "Cross-department or higher-level authorization requested.";
      complaint.approval = {
        required: true,
        status: "Pending HOD Approval",
        requestedBy: actor,
        targetDepartment: targetDepartment || complaint.department,
        note: approvalNote,
        updatedAt: ts,
      };
      complaint.history.push({
        action: "Approval Requested",
        status: complaint.status,
        note: approvalNote,
        actor,
        timestamp: ts,
      });
    } else if (action === "approve" || action === "reject") {
      if (!["HOD", "Administrator", "Super Administrator"].includes(req.user.role)) {
        throw new ForbiddenError("Only HOD or Administrator can approve or reject workflows");
      }
      const nextApprovalStatus = action === "approve" ? "Approved" : "Rejected";
      complaint.approval = {
        ...complaint.approval,
        required: true,
        status: nextApprovalStatus,
        reviewedBy: actor,
        note: note || complaint.approval?.note || "",
        updatedAt: ts,
      };
      if (action === "approve" && complaint.approval.targetDepartment) {
        complaint.department = complaint.approval.targetDepartment;
      }
      complaint.history.push({
        action: `HOD ${nextApprovalStatus}`,
        status: complaint.status,
        note: note || `Workflow ${nextApprovalStatus.toLowerCase()} by ${actor}.`,
        actor,
        timestamp: ts,
      });
    }

    await complaint.save();
    await writeAuditLog(
      req,
      "APPROVAL_WORKFLOW",
      "Complaint",
      complaint.complaint_id,
      `${action}: ${note || ""}`
    );
    const payload = redactComplaintForViewer(complaint.toObject(), req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(complaint.toObject(), null));
    res.json(payload);
  }
);

router.post(
  "/:complaint_id/survey",
  requireDatabase,
  requireAuth,
  validate(surveySchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const existing = await Complaint.findOne({ complaint_id: complaintId }).lean();
    if (!existing) throw new NotFoundError("Complaint not found");
    if (existing.status !== "Resolved") {
      throw new ValidationError("Surveys can only be submitted for resolved complaints");
    }

    const isStaff = [
      "Department Coordinator",
      "HOD",
      "Administrator",
      "Super Administrator",
    ].includes(req.user.role);
    const isOwner =
      (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
      (existing.student_email &&
        req.user.email &&
        existing.student_email.toLowerCase() === req.user.email.toLowerCase());
    if (!isStaff && !isOwner) {
      throw new ForbiddenError("Forbidden: only the complaint owner can rate this resolution");
    }

    const { overall, speed, quality, courtesy, nps, categoryResponses, comment } =
      req.body as SurveyDto;
    const ratingVal = Math.min(5, Math.max(1, Number(overall) || 5));
    const npsVal =
      typeof nps === "number" && Number.isFinite(nps) ? Math.min(10, Math.max(0, Math.round(nps))) : null;
    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: complaintId },
      {
        $set: {
          rating: ratingVal,
          survey: {
            overall: ratingVal,
            speed: Math.min(5, Math.max(1, Number(speed) || ratingVal)),
            quality: Math.min(5, Math.max(1, Number(quality) || ratingVal)),
            courtesy: Math.min(5, Math.max(1, Number(courtesy) || ratingVal)),
            nps: npsVal,
            categoryResponses: Array.isArray(categoryResponses) ? categoryResponses : [],
            comment: String(comment || "").trim(),
            submittedAt: nowIso(),
            reminderSentAt: existing.survey?.reminderSentAt || null,
            reminderCount: existing.survey?.reminderCount || 0,
          },
        },
        $push: {
          history: {
            action: "Satisfaction Survey Submitted",
            status: "Resolved",
            note: `CSAT ${ratingVal}/5${npsVal !== null ? ` · NPS ${npsVal}/10` : ""}${comment ? ` — "${comment}"` : ""}`,
            actor: req.user.name || "Student",
            timestamp: nowIso(),
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Complaint not found");

    const payload = redactComplaintForViewer(updated.toObject(), req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated.toObject(), null));
    res.json(payload);
  }
);

router.post(
  "/:complaint_id/comments",
  requireDatabase,
  requireAuth,
  validate(commentSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const complaintId = String(req.params.complaint_id);
    const { message, visibility = "public", attachments = [] } = req.body as CommentDto;

    const isStaff = [
      "Department Coordinator",
      "HOD",
      "Administrator",
      "Super Administrator",
    ].includes(req.user.role);

    if (visibility === "internal" && !isStaff) {
      throw new ForbiddenError("Forbidden: only staff members can post internal-only notes");
    }

    const sanitizedMessage = sanitizeCommentMarkdown(message).slice(0, 2000);
    if (!sanitizedMessage) {
      throw new ValidationError("Comment message cannot be empty after sanitization");
    }

    const directory = await getMentionableStaffDirectory();
    const mentionedStaff = extractMentionedStaff(sanitizedMessage, directory);
    const ts = nowIso();

    const comment = {
      author: req.user.name || "Authenticated User",
      author_id: req.user.sub,
      author_email: req.user.email,
      role: req.user.role || "Student",
      message: sanitizedMessage,
      visibility,
      mentions: mentionedStaff.map((m) => m.email),
      attachments,
      reactions: [],
      read_by: [{ userId: req.user.sub, name: req.user.name || "User", readAt: ts }],
      edited_at: null,
      edit_history: [],
      is_deleted: false,
      deleted_by: "",
      deleted_at: null,
      created_at: ts,
    };

    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: complaintId },
      {
        $push: {
          comments: comment,
          history: {
            action: visibility === "internal" ? "Internal Staff Note Added" : "Comment Added",
            status: "",
            note:
              visibility === "internal"
                ? `${comment.author} (${comment.role}) posted an internal note.`
                : `${comment.author} (${comment.role}): ${comment.message.slice(0, 80)}`,
            actor: comment.author,
            timestamp: comment.created_at,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updated) throw new NotFoundError("Complaint not found");
    const savedComment = updated.comments[updated.comments.length - 1];

    emitToTicketRoom(
      complaintId,
      "comment:created",
      {
        ticketId: complaintId,
        comment: savedComment,
      },
      { staffOnly: visibility === "internal" }
    );

    await notifyWatchersAndMentions({
      complaint: updated,
      actorUserId: req.user.sub,
      actorName: comment.author,
      trigger: "comment",
      comment: savedComment,
      mentionedStaff,
    });

    const payload = redactComplaintForViewer(updated.toObject(), req.user);
    if (visibility !== "internal") {
      broadcastEvent("complaint_updated", redactComplaintForViewer(updated.toObject(), null));
    }
    res.status(201).json(payload);
  }
);

router.delete(
  "/:complaint_id",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(complaintIdParamsSchema),
  async (req: Request, res: Response) => {
    const complaintId = String(req.params.complaint_id);
    const deleted = await Complaint.findOneAndDelete({ complaint_id: complaintId });
    if (!deleted) throw new NotFoundError("Complaint not found");
    await writeAuditLog(req, "COMPLAINT_DELETED", "Complaint", complaintId);
    broadcastEvent("complaint_deleted", { complaint_id: complaintId });
    res.json({
      message: "Complaint deleted successfully",
      complaint_id: complaintId,
    });
  }
);

export default router;
