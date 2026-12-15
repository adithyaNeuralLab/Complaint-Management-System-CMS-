import crypto from "crypto";
import express, { type Request, type Response } from "express";
import {
  Complaint,
  KnowledgeArticle,
  NotificationLog,
  SystemConfig,
  Appointment,
  CampusAsset,
  BudgetEntry,
  PollSuggestion,
  User,
} from "../models";
import { requireDatabase, getDbStatus, getSystemConfig } from "../config/db";
import { validate } from "../middleware/validate";
import {
  triggerSosSchema,
  parentConsentSchema,
  parentTrackQuerySchema,
  addSubtaskSchema,
  updateSubtaskSchema,
  esignComplaintSchema,
  addEvidenceSchema,
  complaintParamOnlySchema,
  createAppointmentSchema,
  updateAppointmentSchema,
  createPollSchema,
  votePollSchema,
  createAssetSchema,
  updateAssetSchema,
  createBudgetSchema,
  createCampusSchema,
  complianceReportQuerySchema,
  drRestoreSchema,
  type TriggerSosDto,
  type ParentConsentDto,
  type AddSubtaskDto,
  type UpdateSubtaskDto,
  type EsignComplaintDto,
  type AddEvidenceDto,
  type CreateAppointmentDto,
  type UpdateAppointmentDto,
  type CreatePollDto,
  type VotePollDto,
  type CreateAssetDto,
  type UpdateAssetDto,
  type CreateBudgetDto,
  type CreateCampusDto,
  type DrRestoreDto,
} from "../schemas/governanceSchemas";
import {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
} from "../services/complaintHelpers";
import {
  getOpsMetricsSnapshot,
  buildComplianceReport,
  createDrSnapshot,
  verifyDrSnapshot,
} from "../services/opsAndBackupService";
import {
  AuthError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../utils/errors";
import {
  analyzeSentiment,
  summarizeComplaintThread,
  detectRecurringIssues,
  forecastDepartmentWorkload,
} from "../utils/nlpEngine";
import {
  authenticateOptional,
  requireAuth,
  requireRoles,
  computeSha256,
} from "../utils/security";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";

const router = express.Router();

// 1) Public Campus Issue Bulletin Board (non-sensitive infrastructure issues)
router.get("/public/bulletin", requireDatabase, async (_req: Request, res: Response) => {
  const docs = await Complaint.find(
    {
      is_archived: { $ne: true },
      is_confidential: { $ne: true },
      category: { $ne: "Safety & Ethics" },
    },
    {
      complaint_id: 1,
      category: 1,
      department: 1,
      campus_zone: 1,
      location: 1,
      priority: 1,
      status: 1,
      date_submitted: 1,
      resolution_date: 1,
      upvote_count: 1,
      description: 1,
    }
  )
    .sort({ date_submitted: -1 })
    .limit(30)
    .lean();
  res.json(docs);
});

// 2) Emergency SOS Reporting
router.post(
  "/sos",
  requireDatabase,
  authenticateOptional,
  validate(triggerSosSchema),
  async (req: Request, res: Response) => {
    const body = req.body as TriggerSosDto;
    const sosType = String(body.sos_type || "Safety & Medical Emergency").trim();
    const location = String(body.location || "Campus Grounds").trim();
    const description = String(
      body.description ||
        `EMERGENCY SOS (${sosType}) triggered at ${location}. Immediate security & medical response required.`
    ).trim();

    const finalId = await generateNextComplaintId();
    const submittedIso = nowIso();
    const ticket = await Complaint.create({
      complaint_id: finalId,
      tracking_token: `SOS-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
      reporter_user_id: req.user?.sub || "",
      reporter_role: req.user?.role || "Student",
      is_emergency: true,
      sos_type: sosType,
      is_confidential: sosType.toLowerCase().includes("harassment"),
      student_name: String(body.student_name || req.user?.name || "SOS Campus Reporter").trim(),
      student_id: String(body.student_id || "").trim(),
      student_phone: String(body.student_phone || "").trim(),
      category: "Safety & Ethics",
      department: "Campus Safety & Grievance Cell",
      campus_zone: String(body.campus_zone || location || "Main Gate & Security"),
      location,
      description,
      urgency: 5,
      severity: 5,
      impact: 5,
      priority_score: 125,
      priority: "High",
      status: "Escalated",
      assigned_to: "Chief Safety Officer",
      assigned_user_email: "admin@campus.edu",
      date_submitted: todayDate(),
      sla_hours: 1,
      sla_due_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      sentiment: analyzeSentiment(description),
      ai_summary: `SOS CRITICAL ALERT (${sosType}) at ${location}. Immediate response dispatched.`,
      history: [
        {
          action: "EMERGENCY SOS TRIGGERED",
          status: "Escalated",
          note: `Immediate alert sent to Campus Security, Chief Warden & Admin (${sosType}).`,
          actor: req.user?.name || body.student_name || "SOS Reporter",
          timestamp: submittedIso,
        },
      ],
    });

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "SOS_EMERGENCY",
      ticketId: finalId,
      subject: `URGENT SOS ALERT ${finalId}: ${sosType} @ ${location}`,
      message: description,
      recipientEmail: "admin@campus.edu",
      recipientRole: "Administrator",
    });

    await writeAuditLog(req, "SOS_TRIGGERED", "Complaint", finalId, `${sosType} at ${location}`);
    broadcastEvent("sos_alert", { complaint_id: finalId, sos_type: sosType, location });
    res.status(201).json(ticket);
  }
);

// 3) Parent / Guardian Consent & Tracking Portal
router.post(
  "/complaints/:id/parent-consent",
  requireDatabase,
  requireAuth,
  validate(parentConsentSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const id = String(req.params.id);
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");

    const isAdmin = ["Administrator", "Super Administrator", "HOD"].includes(req.user.role);
    const isOwner =
      ticket.reporter_user_id === req.user.sub ||
      (ticket.student_email &&
        ticket.student_email.toLowerCase() === req.user.email?.toLowerCase());
    if (!isAdmin && !isOwner) {
      throw new ForbiddenError("Only the student owner or admin can manage parent consent.");
    }

    const { enabled } = req.body as ParentConsentDto;
    ticket.parent_consent_enabled = enabled;
    ticket.parent_access_code = enabled
      ? `PAR-${crypto.randomBytes(2).toString("hex").toUpperCase()}`
      : "";
    ticket.history.push({
      action: enabled ? "Parent Tracking Consent Granted" : "Parent Tracking Consent Revoked",
      status: ticket.status,
      note: enabled ? "Consent access code issued for guardian lookup." : "Guardian lookup disabled.",
      actor: req.user.name,
      timestamp: nowIso(),
    });
    await ticket.save();
    res.json({
      complaint_id: ticket.complaint_id,
      parent_consent_enabled: ticket.parent_consent_enabled,
      parent_access_code: ticket.parent_access_code,
    });
  }
);

router.get(
  "/parent/track",
  requireDatabase,
  validate(parentTrackQuerySchema),
  async (req: Request, res: Response) => {
    const query = req.query as { ticketId: string; accessCode: string };
    const ticketId = query.ticketId.trim().toUpperCase();
    const accessCode = query.accessCode.trim().toUpperCase();

    const ticket = await Complaint.findOne({ complaint_id: ticketId }).lean();
    if (!ticket || !ticket.parent_consent_enabled || ticket.parent_access_code !== accessCode) {
      throw new ForbiddenError(
        "Invalid ticket ID, missing student consent, or wrong access code."
      );
    }

    res.json({
      complaint_id: ticket.complaint_id,
      category: ticket.category,
      department: ticket.department,
      status: ticket.status,
      priority: ticket.priority,
      date_submitted: ticket.date_submitted,
      sla_due_at: ticket.sla_due_at,
      resolution_date: ticket.resolution_date,
      assigned_to: ticket.assigned_to,
      campus_zone: ticket.campus_zone,
      feedback: ticket.feedback,
      ai_summary: ticket.ai_summary || summarizeComplaintThread(ticket),
      history: (ticket.history || []).slice(-6),
    });
  }
);

// 4) Subtasks, Digital E-Signature, Evidence Versioning & AI Summary
router.post(
  "/complaints/:id/subtasks",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(addSubtaskSchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { title, assignee } = req.body as AddSubtaskDto;
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");

    ticket.subtasks.push({
      title,
      assignee: String(assignee || ticket.assigned_to || "Staff"),
      status: "Pending",
      updatedAt: nowIso(),
    });
    await ticket.save();
    res.status(201).json(ticket);
  }
);

router.patch(
  "/complaints/:id/subtasks/:subId",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(updateSubtaskSchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const subId = String(req.params.subId);
    const { status } = req.body as UpdateSubtaskDto;
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");
    const sub = ticket.subtasks.find((item) => String(item._id) === subId);
    if (!sub) throw new NotFoundError("Subtask not found");
    if (status) {
      sub.status = status;
      sub.updatedAt = nowIso();
    }
    await ticket.save();
    res.json(ticket);
  }
);

router.post(
  "/complaints/:id/esign",
  requireDatabase,
  requireAuth,
  requireRoles("HOD", "Administrator"),
  validate(esignComplaintSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const id = String(req.params.id);
    const body = req.body as EsignComplaintDto;
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");

    const statement = String(
      body.statement || "Digitally authorized for grievance resolution & budget release."
    ).trim();
    const signedAt = nowIso();
    const signatureHash = computeSha256(
      `${ticket.complaint_id}|${req.user.email}|${signedAt}|${statement}`
    )
      .slice(0, 24)
      .toUpperCase();

    ticket.e_signature = {
      signedBy: req.user.name,
      role: req.user.role,
      signedAt,
      signatureHash,
      statement,
    };
    ticket.approval = {
      ...ticket.approval,
      required: true,
      status: "Approved",
      reviewedBy: req.user.name,
      updatedAt: signedAt,
      note: `Digitally signed [${signatureHash}]: ${statement}`,
    };
    ticket.history.push({
      action: "Digital E-Signature Approved",
      status: ticket.status,
      note: `Signed by ${req.user.name} (${req.user.role}) · Sig ${signatureHash}`,
      actor: req.user.name,
      timestamp: signedAt,
    });
    await ticket.save();
    await writeAuditLog(
      req,
      "COMPLAINT_ESIGNED",
      "Complaint",
      ticket.complaint_id,
      `Sig=${signatureHash}`
    );
    res.json(ticket);
  }
);

router.post(
  "/complaints/:id/evidence",
  requireDatabase,
  requireAuth,
  validate(addEvidenceSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const id = String(req.params.id);
    const { file, accessLevel } = req.body as AddEvidenceDto;
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");

    const existingSameName = (ticket.attachments || []).filter(
      (a) => a.originalName === file.originalName
    );
    const nextVersion = existingSameName.length + 1;
    ticket.attachments.push({
      filename: String(file.filename || "evidence"),
      originalName: String(file.originalName || "evidence"),
      mimeType: String(file.mimeType || "application/octet-stream"),
      size: Number(file.size || 0),
      url: String(file.url),
      uploadedAt: nowIso(),
      sha256: String(file.sha256 || computeSha256(String(file.url))),
      version: nextVersion,
      accessLevel: accessLevel || "internal",
      aiMediaTags: Array.isArray(file.aiMediaTags) ? file.aiMediaTags : [],
    });
    ticket.history.push({
      action: "Evidence Version Added",
      status: ticket.status,
      note: `Uploaded ${file.originalName || "evidence"} (v${nextVersion})`,
      actor: req.user.name,
      timestamp: nowIso(),
    });
    await ticket.save();
    res.status(201).json(ticket);
  }
);

router.post(
  "/complaints/:id/ai-summary",
  requireDatabase,
  validate(complaintParamOnlySchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const ticket = await Complaint.findOne({ complaint_id: id });
    if (!ticket) throw new NotFoundError("Complaint not found");
    const summary = summarizeComplaintThread(ticket.toObject());
    ticket.ai_summary = summary;
    await ticket.save();
    res.json({ complaint_id: ticket.complaint_id, ai_summary: summary });
  }
);

// 5) Appointments & Meeting Minutes
router.get(
  "/appointments",
  requireDatabase,
  authenticateOptional,
  async (_req: Request, res: Response) => {
    const rows = await Appointment.find().sort({ scheduledDate: 1 }).lean();
    res.json(rows);
  }
);

router.post(
  "/appointments",
  requireDatabase,
  requireAuth,
  validate(createAppointmentSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const b = req.body as CreateAppointmentDto;
    const created = await Appointment.create({
      ticketId: String(b.ticketId || ""),
      studentName: String(b.studentName || req.user.name),
      studentEmail: req.user.email || "",
      officerName: b.officerName,
      officerRole: String(b.officerRole || "HOD"),
      department: String(b.department || "General"),
      scheduledDate: b.scheduledDate,
      timeSlot: b.timeSlot,
      mode: b.mode || "In-Person",
      agenda: String(b.agenda || "Grievance resolution consultation"),
      campusId: String(b.campusId || "MAIN-BLR"),
    });
    res.status(201).json(created);
  }
);

router.patch(
  "/appointments/:id",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(updateAppointmentSchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = req.body as UpdateAppointmentDto;
    const updates: Record<string, unknown> = {};
    if (body.status) updates.status = body.status;
    if (body.minutes !== undefined) updates.minutes = body.minutes;
    if (Array.isArray(body.actionItems)) updates.actionItems = body.actionItems;

    const updated = await Appointment.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Appointment not found");
    res.json(updated);
  }
);

// 6) Student Suggestions & Campus Polls
router.get("/polls", requireDatabase, async (_req: Request, res: Response) => {
  const rows = await PollSuggestion.find().sort({ createdAt: -1 }).lean();
  res.json(rows);
});

router.post(
  "/polls",
  requireDatabase,
  requireAuth,
  validate(createPollSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const b = req.body as CreatePollDto;
    const options = Array.isArray(b.options)
      ? b.options.filter(Boolean).map((lbl) => ({ label: String(lbl), votes: 0 }))
      : [];
    const created = await PollSuggestion.create({
      type: b.type === "poll" ? "poll" : "suggestion",
      title: b.title,
      description: String(b.description || "").trim(),
      category: String(b.category || "Other"),
      options,
      authorName: req.user.name || "Student",
      campusId: String(b.campusId || "MAIN-BLR"),
    });
    res.status(201).json(created);
  }
);

router.post(
  "/polls/:id/vote",
  requireDatabase,
  authenticateOptional,
  validate(votePollSchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = req.body as VotePollDto;
    const doc = await PollSuggestion.findById(id);
    if (!doc) throw new NotFoundError("Poll or suggestion not found");

    if (doc.type === "poll" && typeof body.optionIndex === "number") {
      const opt = doc.options[body.optionIndex];
      if (!opt) throw new ValidationError("Invalid option");
      opt.votes += 1;
    } else {
      doc.upvotes += 1;
    }
    await doc.save();
    res.json(doc);
  }
);

// 7) Campus Assets & Maintenance Schedules
router.get("/assets", requireDatabase, async (_req: Request, res: Response) => {
  const rows = await CampusAsset.find().sort({ assetCode: 1 }).lean();
  res.json(rows);
});

router.post(
  "/assets",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(createAssetSchema),
  async (req: Request, res: Response) => {
    const b = req.body as CreateAssetDto;
    const created = await CampusAsset.create({
      assetCode: b.assetCode.toUpperCase(),
      name: b.name,
      category: String(b.category || "Classroom"),
      department: String(b.department || "Academic Facilities"),
      location: b.location,
      zone: String(b.zone || "Academic Block A"),
      warrantyUntil: String(b.warrantyUntil || "2028-12-31"),
      status: b.status || "Operational",
      nextServiceAt: String(b.nextServiceAt || todayDate()),
      repairCostTotal: Number(b.repairCostTotal || 0),
    });
    res.status(201).json(created);
  }
);

router.patch(
  "/assets/:id",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  validate(updateAssetSchema),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const body = req.body as UpdateAssetDto;
    const updated = await CampusAsset.findByIdAndUpdate(
      id,
      { $set: body },
      { returnDocument: "after" }
    );
    if (!updated) throw new NotFoundError("Asset not found");
    res.json(updated);
  }
);

// 8) Department Budgets & Maintenance Expenditure
router.get("/budgets", requireDatabase, async (_req: Request, res: Response) => {
  const rows = await BudgetEntry.find().sort({ createdAt: -1 }).lean();
  res.json(rows);
});

router.post(
  "/budgets",
  requireDatabase,
  requireAuth,
  requireRoles("HOD", "Administrator"),
  validate(createBudgetSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const b = req.body as CreateBudgetDto;
    const sigHash = computeSha256(`${b.department}|${req.user.email}|${Date.now()}`)
      .slice(0, 16)
      .toUpperCase();
    const created = await BudgetEntry.create({
      department: b.department,
      allocatedAmount: Number(b.allocatedAmount || 0),
      spentAmount: Number(b.spentAmount || 0),
      ticketId: String(b.ticketId || ""),
      description: String(b.description || "Maintenance allocation"),
      approvedBy: req.user.name,
      eSignatureHash: sigHash,
    });
    res.status(201).json(created);
  }
);

// 9) Multi-Campus Super Admin View
router.get("/campuses", requireDatabase, async (_req: Request, res: Response) => {
  const cfg = await getSystemConfig();
  const complaints = await Complaint.find(
    { is_archived: { $ne: true } },
    { campusId: 1, status: 1, priority: 1 }
  ).lean();
  const campuses = (cfg.campuses || []).map((cp) => {
    const subset = complaints.filter((c) => (c.campusId || "MAIN-BLR") === cp.campusId);
    return {
      ...cp,
      totalComplaints: subset.length,
      openComplaints: subset.filter((c) => c.status !== "Resolved").length,
      highPriority: subset.filter((c) => c.priority === "High" && c.status !== "Resolved").length,
    };
  });
  res.json(campuses);
});

router.post(
  "/campuses",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  validate(createCampusSchema),
  async (req: Request, res: Response) => {
    const { campusId, name, code, city, activeStudents } = req.body as CreateCampusDto;
    const updated = await SystemConfig.findOneAndUpdate(
      { key: "default" },
      {
        $push: {
          campuses: {
            campusId: campusId.toUpperCase(),
            name,
            code: String(code || campusId),
            city: String(city || "Bengaluru"),
            activeStudents: Number(activeStudents || 1000),
            status: "Operational",
          },
        },
      },
      { returnDocument: "after", upsert: true }
    );
    res.status(201).json(updated?.campuses || []);
  }
);

// 10) NBA / NAAC / IQAC Compliance & Staff Evaluation Analytics
router.get(
  "/compliance/report",
  requireDatabase,
  validate(complianceReportQuerySchema),
  async (req: Request, res: Response) => {
    const { framework } = req.query as { framework: string };
    const [complaints, assets, budgets, appointments] = await Promise.all([
      Complaint.find().lean(),
      CampusAsset.find().lean(),
      BudgetEntry.find().lean(),
      Appointment.find().lean(),
    ]);
    res.json(buildComplianceReport({ framework, complaints, assets, budgets, appointments }));
  }
);

router.get("/analytics/evaluation", requireDatabase, async (_req: Request, res: Response) => {
  const [complaints, staff] = await Promise.all([
    Complaint.find({ is_archived: { $ne: true } }).lean(),
    User.find(
      { role: { $in: ["Department Coordinator", "HOD", "Administrator"] } },
      { name: 1, email: 1, role: 1, department: 1, isAvailable: 1 }
    ).lean(),
  ]);

  const staffScores = staff.map((member) => {
    const owned = complaints.filter((c) => c.assigned_to === member.name);
    const resolved = owned.filter((c) => c.status === "Resolved");
    const ratings = owned
      .map((c) => c.survey?.overall ?? c.rating)
      .filter((r): r is number => typeof r === "number");
    const avgRating = ratings.length
      ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2))
      : 4.3;
    const overdue = owned.filter((c) => c.is_overdue && c.status !== "Resolved").length;
    const resolutionRate = owned.length ? Math.round((resolved.length / owned.length) * 100) : 100;
    const efficiencyScore = Math.max(
      40,
      Math.min(99, Math.round(resolutionRate * 0.65 + avgRating * 7 - overdue * 8))
    );

    return {
      name: member.name,
      role: member.role,
      department: member.department,
      assignedCount: owned.length,
      resolvedCount: resolved.length,
      overdueCount: overdue,
      avgRating,
      resolutionRate,
      efficiencyScore,
    };
  });

  res.json({
    staffScores,
    recurringIssues: detectRecurringIssues(complaints),
    departmentForecast: forecastDepartmentWorkload(complaints),
  });
});

// 11) Real-Time Ops Metrics & Cloud Disaster Recovery Backup/Restore
router.get(
  "/ops/metrics",
  requireAuth,
  requireRoles("HOD", "Administrator"),
  (_req: Request, res: Response) => {
    res.json(getOpsMetricsSnapshot(getDbStatus()));
  }
);

router.get(
  "/ops/backup",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  async (req: Request, res: Response) => {
    const [complaints, knowledgeArticles, assets, budgets, appointments, polls] = await Promise.all(
      [
        Complaint.find().lean(),
        KnowledgeArticle.find().lean(),
        CampusAsset.find().lean(),
        BudgetEntry.find().lean(),
        Appointment.find().lean(),
        PollSuggestion.find().lean(),
      ]
    );
    const snapshot = createDrSnapshot({
      complaints,
      knowledgeArticles,
      assets,
      budgets,
      appointments,
      polls,
    });
    await writeAuditLog(
      req,
      "DR_BACKUP_EXPORTED",
      "System",
      "Snapshot",
      `SHA256=${snapshot.checksumSha256.slice(0, 16)}`
    );
    res.json(snapshot);
  }
);

router.post(
  "/ops/restore",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  validate(drRestoreSchema),
  async (req: Request, res: Response) => {
    const body = req.body as DrRestoreDto;
    const check = verifyDrSnapshot(body);
    if (!check.valid) {
      throw new ValidationError(check.reason || "Invalid DR snapshot");
    }
    await writeAuditLog(
      req,
      "DR_BACKUP_VERIFIED",
      "System",
      "Snapshot",
      `Verified ${body.checksumSha256.slice(0, 16)}`
    );
    res.json({
      restored: true,
      verifiedSha256: body.checksumSha256,
      recordCounts: body.recordCounts || {},
      message: "DR snapshot integrity verified and restoration dry-run confirmed.",
    });
  }
);

export default router;
