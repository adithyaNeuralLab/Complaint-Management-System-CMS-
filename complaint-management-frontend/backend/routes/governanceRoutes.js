const crypto = require("crypto");
const express = require("express");
const {
  Complaint,
  KnowledgeArticle,
  NotificationLog,
  SystemConfig,
  Appointment,
  CampusAsset,
  BudgetEntry,
  PollSuggestion,
  User,
} = require("../models");
const { requireDatabase, getDbStatus, getSystemConfig } = require("../config/db");
const {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
} = require("../services/complaintHelpers");
const {
  getOpsMetricsSnapshot,
  buildComplianceReport,
  createDrSnapshot,
  verifyDrSnapshot,
} = require("../services/opsAndBackupService");
const {
  analyzeSentiment,
  summarizeComplaintThread,
  detectRecurringIssues,
  forecastDepartmentWorkload,
} = require("../utils/nlpEngine");
const {
  authenticateOptional,
  requireAuth,
  requireRoles,
  computeSha256,
} = require("../utils/security");
const { broadcastEvent, dispatchMultiChannelNotification } = require("../utils/notifications");

const router = express.Router();

// 1) Public Campus Issue Bulletin Board (non-sensitive infrastructure issues)
router.get("/public/bulletin", requireDatabase, async (_req, res) => {
  try {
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
  } catch (err) {
    res.status(500).json({ message: "Failed to load bulletin", error: err.message });
  }
});

// 2) Emergency SOS Reporting
router.post("/sos", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const body = req.body || {};
    const sosType = String(body.sos_type || "Safety & Medical Emergency").trim();
    const location = String(body.location || "Campus Grounds").trim();
    const description = String(
      body.description || `EMERGENCY SOS (${sosType}) triggered at ${location}. Immediate security & medical response required.`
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
      student_id: String(body.student_id || req.user?.studentOrStaffId || "").trim(),
      student_phone: String(body.student_phone || req.user?.phone || "").trim(),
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
  } catch (err) {
    res.status(500).json({ message: "SOS dispatch failed", error: err.message });
  }
});

// 3) Parent / Guardian Consent & Tracking Portal
router.post("/complaints/:id/parent-consent", requireDatabase, requireAuth, async (req, res) => {
  try {
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });

    const isAdmin = ["Administrator", "Super Administrator", "HOD"].includes(req.user.role);
    const isOwner =
      ticket.reporter_user_id === req.user.sub ||
      (ticket.student_email && ticket.student_email.toLowerCase() === req.user.email?.toLowerCase());
    if (!isAdmin && !isOwner) {
      return res.status(403).json({ message: "Only the student owner or admin can manage parent consent." });
    }

    const enabled = Boolean(req.body?.enabled ?? true);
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
  } catch (err) {
    res.status(500).json({ message: "Consent update failed", error: err.message });
  }
});

router.get("/parent/track", requireDatabase, async (req, res) => {
  try {
    const ticketId = String(req.query.ticketId || "").trim().toUpperCase();
    const accessCode = String(req.query.accessCode || "").trim().toUpperCase();
    if (!ticketId || !accessCode) {
      return res.status(400).json({ message: "Both ticketId and parent accessCode are required" });
    }

    const ticket = await Complaint.findOne({ complaint_id: ticketId }).lean();
    if (!ticket || !ticket.parent_consent_enabled || ticket.parent_access_code !== accessCode) {
      return res.status(403).json({ message: "Invalid ticket ID, missing student consent, or wrong access code." });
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
  } catch (err) {
    res.status(500).json({ message: "Parent portal lookup failed", error: err.message });
  }
});

// 4) Subtasks, Digital E-Signature, Evidence Versioning & AI Summary
router.post("/complaints/:id/subtasks", requireDatabase, requireAuth, requireRoles("Department Coordinator", "HOD", "Administrator"), async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    if (!title) return res.status(400).json({ message: "Subtask title is required" });
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });

    ticket.subtasks.push({
      title,
      assignee: String(req.body?.assignee || ticket.assigned_to || "Staff"),
      status: "Pending",
      updatedAt: nowIso(),
    });
    await ticket.save();
    res.status(201).json(ticket);
  } catch (err) {
    res.status(500).json({ message: "Failed adding subtask", error: err.message });
  }
});

router.patch("/complaints/:id/subtasks/:subId", requireDatabase, requireAuth, requireRoles("Department Coordinator", "HOD", "Administrator"), async (req, res) => {
  try {
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });
    const sub = ticket.subtasks.id(req.params.subId);
    if (!sub) return res.status(404).json({ message: "Subtask not found" });
    if (["Pending", "In Progress", "Done"].includes(req.body?.status)) {
      sub.status = req.body.status;
      sub.updatedAt = nowIso();
    }
    await ticket.save();
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ message: "Subtask update failed", error: err.message });
  }
});

router.post("/complaints/:id/esign", requireDatabase, requireAuth, requireRoles("HOD", "Administrator"), async (req, res) => {
  try {
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });

    const statement = String(req.body?.statement || "Digitally authorized for grievance resolution & budget release.").trim();
    const signedAt = nowIso();
    const signatureHash = computeSha256(`${ticket.complaint_id}|${req.user.email}|${signedAt}|${statement}`).slice(0, 24).toUpperCase();

    ticket.e_signature = {
      signedBy: req.user.name,
      role: req.user.role,
      signedAt,
      signatureHash,
      statement,
    };
    ticket.approval = {
      ...(ticket.approval || {}),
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
    await writeAuditLog(req, "COMPLAINT_ESIGNED", "Complaint", ticket.complaint_id, `Sig=${signatureHash}`);
    res.json(ticket);
  } catch (err) {
    res.status(500).json({ message: "E-Signature failed", error: err.message });
  }
});

router.post("/complaints/:id/evidence", requireDatabase, requireAuth, async (req, res) => {
  try {
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });
    const file = req.body?.file;
    if (!file || !file.url) return res.status(400).json({ message: "Attachment file object required" });

    const existingSameName = (ticket.attachments || []).filter((a) => a.originalName === file.originalName);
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
      accessLevel: ["public", "internal", "restricted"].includes(req.body?.accessLevel)
        ? req.body.accessLevel
        : "internal",
      aiMediaTags: Array.isArray(file.aiMediaTags) ? file.aiMediaTags : [],
    });
    ticket.history.push({
      action: "Evidence Version Added",
      status: ticket.status,
      note: `Uploaded ${file.originalName} (v${nextVersion})`,
      actor: req.user.name,
      timestamp: nowIso(),
    });
    await ticket.save();
    res.status(201).json(ticket);
  } catch (err) {
    res.status(500).json({ message: "Failed adding evidence", error: err.message });
  }
});

router.post("/complaints/:id/ai-summary", requireDatabase, async (req, res) => {
  try {
    const ticket = await Complaint.findOne({ complaint_id: req.params.id });
    if (!ticket) return res.status(404).json({ message: "Complaint not found" });
    const summary = summarizeComplaintThread(ticket.toObject());
    ticket.ai_summary = summary;
    await ticket.save();
    res.json({ complaint_id: ticket.complaint_id, ai_summary: summary });
  } catch (err) {
    res.status(500).json({ message: "AI summary failed", error: err.message });
  }
});

// 5) Appointments & Meeting Minutes
router.get("/appointments", requireDatabase, authenticateOptional, async (_req, res) => {
  const rows = await Appointment.find().sort({ scheduledDate: 1 }).lean();
  res.json(rows);
});

router.post("/appointments", requireDatabase, requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.officerName || !b.scheduledDate || !b.timeSlot) {
      return res.status(400).json({ message: "Officer, date, and time slot are required" });
    }
    const created = await Appointment.create({
      ticketId: String(b.ticketId || ""),
      studentName: String(b.studentName || req.user.name),
      studentEmail: req.user.email || "",
      officerName: String(b.officerName),
      officerRole: String(b.officerRole || "HOD"),
      department: String(b.department || "General"),
      scheduledDate: String(b.scheduledDate),
      timeSlot: String(b.timeSlot),
      mode: ["In-Person", "Video Call", "Counselling"].includes(b.mode) ? b.mode : "In-Person",
      agenda: String(b.agenda || "Grievance resolution consultation"),
      campusId: String(b.campusId || "MAIN-BLR"),
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: "Failed booking appointment", error: err.message });
  }
});

router.patch("/appointments/:id", requireDatabase, requireAuth, requireRoles("Department Coordinator", "HOD", "Administrator"), async (req, res) => {
  try {
    const updates = {};
    if (["Scheduled", "Completed", "Cancelled"].includes(req.body?.status)) {
      updates.status = req.body.status;
    }
    if (Object.hasOwn(req.body || {}, "minutes")) updates.minutes = String(req.body.minutes || "");
    if (Array.isArray(req.body?.actionItems)) updates.actionItems = req.body.actionItems.map(String);

    const updated = await Appointment.findByIdAndUpdate(req.params.id, { $set: updates }, { returnDocument: "after" });
    if (!updated) return res.status(404).json({ message: "Appointment not found" });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: "Appointment update failed", error: err.message });
  }
});

// 6) Student Suggestions & Campus Polls
router.get("/polls", requireDatabase, async (_req, res) => {
  const rows = await PollSuggestion.find().sort({ createdAt: -1 }).lean();
  res.json(rows);
});

router.post("/polls", requireDatabase, requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title) return res.status(400).json({ message: "Title is required" });
    const options = Array.isArray(b.options)
      ? b.options.filter(Boolean).map((lbl) => ({ label: String(lbl), votes: 0 }))
      : [];
    const created = await PollSuggestion.create({
      type: b.type === "poll" ? "poll" : "suggestion",
      title: String(b.title).trim(),
      description: String(b.description || "").trim(),
      category: String(b.category || "Other"),
      options,
      authorName: req.user.name || "Student",
      campusId: String(b.campusId || "MAIN-BLR"),
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: "Failed creating poll/suggestion", error: err.message });
  }
});

router.post("/polls/:id/vote", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const doc = await PollSuggestion.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Poll or suggestion not found" });

    if (doc.type === "poll" && typeof req.body?.optionIndex === "number") {
      const opt = doc.options[req.body.optionIndex];
      if (!opt) return res.status(400).json({ message: "Invalid option" });
      opt.votes += 1;
    } else {
      doc.upvotes += 1;
    }
    await doc.save();
    res.json(doc);
  } catch (err) {
    res.status(500).json({ message: "Vote failed", error: err.message });
  }
});

// 7) Campus Assets & Maintenance Schedules
router.get("/assets", requireDatabase, async (_req, res) => {
  const rows = await CampusAsset.find().sort({ assetCode: 1 }).lean();
  res.json(rows);
});

router.post("/assets", requireDatabase, requireAuth, requireRoles("Department Coordinator", "HOD", "Administrator"), async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.assetCode || !b.name || !b.location) {
      return res.status(400).json({ message: "Asset code, name, and location are required" });
    }
    const created = await CampusAsset.create({
      assetCode: String(b.assetCode).trim().toUpperCase(),
      name: String(b.name).trim(),
      category: String(b.category || "Classroom"),
      department: String(b.department || "Academic Facilities"),
      location: String(b.location).trim(),
      zone: String(b.zone || "Academic Block A"),
      warrantyUntil: String(b.warrantyUntil || "2028-12-31"),
      status: b.status || "Operational",
      nextServiceAt: String(b.nextServiceAt || todayDate()),
      repairCostTotal: Number(b.repairCostTotal || 0),
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: "Failed adding asset", error: err.message });
  }
});

router.patch("/assets/:id", requireDatabase, requireAuth, requireRoles("Department Coordinator", "HOD", "Administrator"), async (req, res) => {
  const updated = await CampusAsset.findByIdAndUpdate(
    req.params.id,
    { $set: req.body || {} },
    { returnDocument: "after" }
  );
  if (!updated) return res.status(404).json({ message: "Asset not found" });
  res.json(updated);
});

// 8) Department Budgets & Maintenance Expenditure
router.get("/budgets", requireDatabase, async (_req, res) => {
  const rows = await BudgetEntry.find().sort({ createdAt: -1 }).lean();
  res.json(rows);
});

router.post("/budgets", requireDatabase, requireAuth, requireRoles("HOD", "Administrator"), async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.department) return res.status(400).json({ message: "Department is required" });
    const sigHash = computeSha256(`${b.department}|${req.user.email}|${Date.now()}`).slice(0, 16).toUpperCase();
    const created = await BudgetEntry.create({
      department: String(b.department),
      allocatedAmount: Number(b.allocatedAmount || 0),
      spentAmount: Number(b.spentAmount || 0),
      ticketId: String(b.ticketId || ""),
      description: String(b.description || "Maintenance allocation"),
      approvedBy: req.user.name,
      eSignatureHash: sigHash,
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ message: "Failed logging budget entry", error: err.message });
  }
});

// 9) Multi-Campus Super Admin View
router.get("/campuses", requireDatabase, async (_req, res) => {
  const cfg = await getSystemConfig();
  const complaints = await Complaint.find({ is_archived: { $ne: true } }, { campusId: 1, status: 1, priority: 1 }).lean();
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

router.post("/campuses", requireDatabase, requireAuth, requireRoles("Administrator"), async (req, res) => {
  const { campusId, name, code, city, activeStudents } = req.body || {};
  if (!campusId || !name) return res.status(400).json({ message: "campusId and name are required" });
  const updated = await SystemConfig.findOneAndUpdate(
    { key: "default" },
    {
      $push: {
        campuses: {
          campusId: String(campusId).toUpperCase(),
          name: String(name),
          code: String(code || campusId),
          city: String(city || "Bengaluru"),
          activeStudents: Number(activeStudents || 1000),
          status: "Operational",
        },
      },
    },
    { returnDocument: "after", upsert: true }
  );
  res.status(201).json(updated.campuses);
});

// 10) NBA / NAAC / IQAC Compliance & Staff Evaluation Analytics
router.get("/compliance/report", requireDatabase, async (req, res) => {
  const framework = req.query.framework || "NAAC";
  const [complaints, assets, budgets, appointments] = await Promise.all([
    Complaint.find().lean(),
    CampusAsset.find().lean(),
    BudgetEntry.find().lean(),
    Appointment.find().lean(),
  ]);
  res.json(buildComplianceReport({ framework, complaints, assets, budgets, appointments }));
});

router.get("/analytics/evaluation", requireDatabase, async (_req, res) => {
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
    const ratings = owned.map((c) => c.survey?.overall ?? c.rating).filter((r) => typeof r === "number");
    const avgRating = ratings.length
      ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2))
      : 4.3;
    const overdue = owned.filter((c) => c.is_overdue && c.status !== "Resolved").length;
    const resolutionRate = owned.length ? Math.round((resolved.length / owned.length) * 100) : 100;
    const efficiencyScore = Math.max(40, Math.min(99, Math.round(resolutionRate * 0.65 + avgRating * 7 - overdue * 8)));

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
router.get("/ops/metrics", requireAuth, requireRoles("HOD", "Administrator"), (_req, res) => {
  res.json(getOpsMetricsSnapshot(getDbStatus()));
});

router.get("/ops/backup", requireDatabase, requireAuth, requireRoles("Administrator"), async (req, res) => {
  const [complaints, knowledgeArticles, assets, budgets, appointments, polls] = await Promise.all([
    Complaint.find().lean(),
    KnowledgeArticle.find().lean(),
    CampusAsset.find().lean(),
    BudgetEntry.find().lean(),
    Appointment.find().lean(),
    PollSuggestion.find().lean(),
  ]);
  const snapshot = createDrSnapshot({
    complaints,
    knowledgeArticles,
    assets,
    budgets,
    appointments,
    polls,
  });
  await writeAuditLog(req, "DR_BACKUP_EXPORTED", "System", "Snapshot", `SHA256=${snapshot.checksumSha256.slice(0, 16)}`);
  res.json(snapshot);
});

router.post("/ops/restore", requireDatabase, requireAuth, requireRoles("Administrator"), async (req, res) => {
  const check = verifyDrSnapshot(req.body);
  if (!check.valid) {
    return res.status(400).json({ message: check.reason });
  }
  await writeAuditLog(req, "DR_BACKUP_VERIFIED", "System", "Snapshot", `Verified ${req.body.checksumSha256.slice(0, 16)}`);
  res.json({
    restored: true,
    verifiedSha256: req.body.checksumSha256,
    recordCounts: req.body.recordCounts || {},
    message: "DR snapshot integrity verified and restoration dry-run confirmed.",
  });
});

module.exports = router;
