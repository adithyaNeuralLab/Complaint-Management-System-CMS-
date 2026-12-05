const crypto = require("crypto");
const express = require("express");
const { Complaint, NotificationLog, SystemConfig } = require("../models");
const { requireDatabase, getSystemConfig } = require("../config/db");
const {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
  pickBalancedAssignee,
  canViewerAccessConfidential,
  redactComplaintForViewer,
  sortComplaintsNaturally,
  sanitizeAttachments,
} = require("../services/complaintHelpers");
const { computeWorkingSlaDueDate } = require("../services/slaService");
const {
  classifyComplaint,
  computePriorityTier,
  findSimilarComplaints,
  analyzeSentiment,
  summarizeComplaintThread,
} = require("../utils/nlpEngine");
const {
  authenticateOptional,
  requireAuth,
  requireRoles,
} = require("../utils/security");
const {
  broadcastEvent,
  dispatchMultiChannelNotification,
} = require("../utils/notifications");

const router = express.Router();

router.post("/check-duplicates", requireDatabase, async (req, res) => {
  try {
    const { description } = req.body || {};
    const existing = await Complaint.find({ is_archived: { $ne: true } }).lean();
    const matches = findSimilarComplaints(description || "", existing);
    res.json({ matches });
  } catch (err) {
    res.status(500).json({ message: "Duplicate check failed", error: err.message });
  }
});

router.get("/track/:ticketId", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const key = req.params.ticketId.trim();
    const ticket = await Complaint.findOne({
      $or: [
        { complaint_id: new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
        { tracking_token: key },
      ],
    }).lean();

    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }
    res.json(redactComplaintForViewer(ticket, req.user));
  } catch (err) {
    res.status(500).json({ message: "Lookup failed", error: err.message });
  }
});

router.get("/stats", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const scope = req.query.scope;
    const query = { is_archived: { $ne: true } };
    if (scope === "mine" && req.user) {
      query.$or = [
        { reporter_user_id: req.user.sub },
        { student_email: req.user.email },
      ];
    }

    const complaints = await Complaint.find(query).lean();
    const byStatus = { Pending: 0, "In Progress": 0, Escalated: 0, Resolved: 0 };
    const byPriority = { High: 0, Medium: 0, Low: 0 };
    const byCategory = {};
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
  } catch (error) {
    res.status(500).json({ message: "Error computing stats", error: error.message });
  }
});

router.get("/", requireDatabase, authenticateOptional, async (req, res) => {
  try {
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
    } = req.query;

    const query = {};
    if (includeArchived !== "true") {
      query.is_archived = { $ne: true };
    }
    if (status && status !== "All") query.status = status;
    if (priority && priority !== "All") query.priority = priority;
    if (category && category !== "All") query.category = category;
    if (department && department !== "All") query.department = department;

    if (mine === "true" && req.user) {
      query.$or = [
        { reporter_user_id: req.user.sub },
        { student_email: req.user.email },
      ];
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
  } catch (error) {
    res.status(500).json({ message: "Error fetching complaints", error: error.message });
  }
});

router.post("/", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const body = req.body || {};
    const isAnonymous = Boolean(body.is_anonymous);
    const studentName = isAnonymous
      ? `Anonymous Reporter #${Math.floor(1000 + Math.random() * 9000)}`
      : String(body.student_name || req.user?.name || "").trim();

    if (!studentName) {
      return res.status(400).json({ message: "Reporter name is required" });
    }
    if (!body.description || String(body.description).trim().length < 5) {
      return res.status(400).json({
        message: "Description must be at least 5 characters long",
      });
    }

    const cfg = await getSystemConfig();
    const aiResult = classifyComplaint(body.description, body.location);

    const category = body.category || aiResult.suggestedCategory || "Other";
    const deptSpec = (cfg.departments || []).find((d) => d.category === category);
    const department =
      body.department || deptSpec?.name || aiResult.suggestedDepartment;

    const matrix = computePriorityTier(
      body.urgency ?? aiResult.urgency,
      body.severity ?? aiResult.severity,
      body.impact ?? aiResult.impact
    );
    const priority = ["High", "Medium", "Low"].includes(body.priority)
      ? body.priority
      : matrix.priority;

    const slaHours = cfg.slaHoursByPriority?.[priority] || 72;
    const submittedIso = nowIso();
    const slaDueAt = computeWorkingSlaDueDate(
      Date.now(),
      slaHours,
      cfg.workingDays,
      cfg.holidays
    );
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
      return res.status(409).json({ message: `Complaint ID ${finalId} already exists` });
    }

    let assignedTo = body.assigned_to ? String(body.assigned_to).trim() : "";
    let assignedEmail = "";
    if (!assignedTo || body.auto_balance) {
      const balanced = await pickBalancedAssignee(department, category, cfg);
      assignedTo = balanced.assigned_to;
      assignedEmail = balanced.assigned_user_email;
    }

    const trackingToken = `TRK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const complaint = await Complaint.create({
      complaint_id: finalId,
      tracking_token: trackingToken,
      reporter_user_id: req.user?.sub || "",
      reporter_role: req.user?.role || "Student",
      is_anonymous: isAnonymous,
      anon_alias: isAnonymous ? studentName : "",
      is_emergency: Boolean(body.is_emergency),
      sos_type: String(body.sos_type || ""),
      is_confidential: Boolean(body.is_confidential),
      campusId: String(body.campusId || req.user?.campusId || "MAIN-BLR"),
      parent_consent_enabled: parentConsentEnabled,
      parent_access_code: parentAccessCode,
      asset_id: String(body.asset_id || ""),
      estimated_cost: Math.max(0, Number(body.estimated_cost) || 0),
      student_name: studentName,
      student_id: isAnonymous
        ? "PROTECTED"
        : String(body.student_id || req.user?.studentOrStaffId || "").trim(),
      student_email: isAnonymous
        ? ""
        : String(body.student_email || req.user?.email || "").trim(),
      student_phone: isAnonymous ? "" : String(body.student_phone || "").trim(),
      category,
      department,
      campus_zone: body.campus_zone || deptSpec?.zone || aiResult.suggestedZone,
      location: String(body.location || "").trim(),
      description: String(body.description).trim(),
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
        description: String(body.description).trim(),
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

    const payload = redactComplaintForViewer(complaint, req.user);
    broadcastEvent("complaint_created", redactComplaintForViewer(complaint, null));
    res.status(201).json(payload);
  } catch (error) {
    res.status(500).json({ message: "Error adding complaint", error: error.message });
  }
});

router.post(
  "/bulk-status",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  async (req, res) => {
    try {
      const { complaint_ids, status, feedback } = req.body || {};
      if (!Array.isArray(complaint_ids) || complaint_ids.length === 0) {
        return res.status(400).json({ message: "complaint_ids array is required" });
      }
      if (!["Pending", "In Progress", "Escalated", "Resolved"].includes(status)) {
        return res.status(400).json({ message: "Invalid target status" });
      }
      const cleanIds = complaint_ids.map((id) => String(id).trim()).filter(Boolean);
      if (cleanIds.length === 0) {
        return res.status(400).json({ message: "Valid complaint_ids are required" });
      }
      const updateSet = { status };
      if (status === "Resolved") {
        updateSet.resolution_date = todayDate();
        updateSet.is_overdue = false;
        updateSet.feedback =
          (feedback && String(feedback).trim()) || "Issue resolved via bulk update.";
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
    } catch (err) {
      res.status(500).json({ message: "Error updating complaints", error: err.message });
    }
  }
);

router.post(
  "/bulk-delete",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  async (req, res) => {
    try {
      const { complaint_ids } = req.body || {};
      if (!Array.isArray(complaint_ids) || complaint_ids.length === 0) {
        return res.status(400).json({ message: "complaint_ids array is required" });
      }
      const cleanIds = complaint_ids.map((id) => String(id).trim()).filter(Boolean);
      if (cleanIds.length === 0) {
        return res.status(400).json({ message: "Valid complaint_ids are required" });
      }
      const result = await Complaint.deleteMany({
        complaint_id: { $in: cleanIds },
      });
      await writeAuditLog(req, "COMPLAINT_BULK_DELETE", "Complaint", cleanIds.join(","));
      broadcastEvent("bulk_refresh", { deleted: cleanIds });
      res.json({
        message: `Deleted ${result.deletedCount} complaint(s)`,
        deletedCount: result.deletedCount,
      });
    } catch (err) {
      res.status(500).json({ message: "Error deleting complaints", error: err.message });
    }
  }
);

async function handleUpdateComplaint(req, res) {
  try {
    const existing = await Complaint.findOne({
      complaint_id: req.params.complaint_id,
    });
    if (!existing) {
      return res.status(404).json({ message: "Complaint not found" });
    }

    const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(req.user.role);
    const isOwner =
      (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
      (existing.student_email &&
        req.user.email &&
        existing.student_email.toLowerCase() === req.user.email.toLowerCase());

    if (!isStaff && !isOwner) {
      return res.status(403).json({
        message: "Forbidden: only assigned staff or the complaint owner can modify this ticket",
      });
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
    ];
    const ownerAllowedFields =
      existing.status === "Pending"
        ? ["description", "location", "campus_zone"]
        : existing.status === "Resolved"
        ? ["rating"]
        : [];

    const allowedFields = isStaff ? staffAllowedFields : ownerAllowedFields;
    const updates = {};
    for (const field of allowedFields) {
      if (Object.hasOwn(req.body, field)) {
        updates[field] =
          field === "attachments"
            ? sanitizeAttachments(req.body[field])
            : req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(403).json({
        message: "Forbidden: no permitted fields to update for your role and ticket status",
      });
    }

    if (updates.status && !["Pending", "In Progress", "Escalated", "Resolved"].includes(updates.status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }
    if (updates.priority && !["High", "Medium", "Low"].includes(updates.priority)) {
      return res.status(400).json({ message: "Invalid priority value" });
    }
    if (
      Object.hasOwn(updates, "rating") &&
      updates.rating !== null &&
      (Number.isNaN(Number(updates.rating)) || Number(updates.rating) < 1 || Number(updates.rating) > 5)
    ) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }

    if (
      Object.hasOwn(updates, "urgency") ||
      Object.hasOwn(updates, "severity") ||
      Object.hasOwn(updates, "impact")
    ) {
      const matrix = computePriorityTier(
        updates.urgency ?? existing.urgency,
        updates.severity ?? existing.severity,
        updates.impact ?? existing.impact
      );
      updates.urgency = matrix.urgency;
      updates.severity = matrix.severity;
      updates.impact = matrix.impact;
      updates.priority_score = matrix.priority_score;
      if (!Object.hasOwn(updates, "priority")) {
        updates.priority = matrix.priority;
      }
    }

    const actor = req.user?.name || req.body.actor || "Staff";
    const historyEntries = [];

    if (updates.status && updates.status !== existing.status) {
      if (updates.status === "Resolved") {
        updates.resolution_date = updates.resolution_date || todayDate();
        updates.is_overdue = false;
      } else {
        updates.resolution_date = null;
      }
      historyEntries.push({
        action: `Status changed: ${existing.status} → ${updates.status}`,
        status: updates.status,
        note: updates.feedback || `Moved to ${updates.status}.`,
        actor,
        timestamp: nowIso(),
      });
    }

    if (updates.assigned_to && updates.assigned_to !== existing.assigned_to) {
      historyEntries.push({
        action: "Reassigned",
        status: updates.status || existing.status,
        note: `Assigned from ${existing.assigned_to || "Unassigned"} to ${updates.assigned_to}.`,
        actor,
        timestamp: nowIso(),
      });
    }

    if (updates.rating && updates.rating !== existing.rating) {
      historyEntries.push({
        action: "Satisfaction Rated",
        status: existing.status,
        note: `Rated ${updates.rating}/5 stars.`,
        actor: existing.is_anonymous ? "Anonymous Reporter" : existing.student_name,
        timestamp: nowIso(),
      });
    }

    const updateOps = { $set: updates };
    if (historyEntries.length > 0) {
      updateOps.$push = { history: { $each: historyEntries } };
    }

    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: req.params.complaint_id },
      updateOps,
      { returnDocument: "after" }
    );

    if (updates.status && updates.status !== existing.status) {
      const eventMap = {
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
    }

    await writeAuditLog(
      req,
      "COMPLAINT_UPDATED",
      "Complaint",
      updated.complaint_id,
      `Fields: ${Object.keys(updates).join(", ")}`
    );

    const payload = redactComplaintForViewer(updated, req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated, null));
    res.json(payload);
  } catch (error) {
    res.status(500).json({ message: "Error updating complaint", error: error.message });
  }
}

router.put("/:complaint_id", requireDatabase, requireAuth, handleUpdateComplaint);
router.patch("/:complaint_id", requireDatabase, requireAuth, handleUpdateComplaint);

router.post("/:complaint_id/reopen", requireDatabase, requireAuth, async (req, res) => {
  try {
    const existing = await Complaint.findOne({ complaint_id: req.params.complaint_id }).lean();
    if (!existing) return res.status(404).json({ message: "Complaint not found" });
    const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(req.user.role);
    const isOwner =
      (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
      (existing.student_email &&
        req.user.email &&
        existing.student_email.toLowerCase() === req.user.email.toLowerCase());
    if (!isStaff && !isOwner) {
      return res.status(403).json({ message: "Forbidden: only the reporter or staff can reopen this ticket" });
    }
    const { reason } = req.body || {};
    if (!reason || String(reason).trim().length < 5) {
      return res.status(400).json({ message: "Please provide a reason for reopening (at least 5 characters)." });
    }
    const actor = req.user?.name || "Student";
    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: req.params.complaint_id },
      {
        $set: { status: "In Progress", resolution_date: null },
        $inc: { reopen_count: 1 },
        $push: {
          history: {
            action: "Complaint Reopened",
            status: "In Progress",
            note: String(reason).trim(),
            actor,
            timestamp: nowIso(),
          },
        },
      },
      { returnDocument: "after" }
    );

    await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "REOPENED",
      ticketId: updated.complaint_id,
      subject: `Complaint Reopened: ${updated.complaint_id}`,
      message: `${actor} reopened ${updated.complaint_id}: ${reason}`,
      recipientEmail: updated.assigned_user_email || "coord@campus.edu",
      recipientRole: "Department Coordinator",
    });

    const payload = redactComplaintForViewer(updated, req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated, null));
    res.json(payload);
  } catch (err) {
    res.status(500).json({ message: "Reopen failed", error: err.message });
  }
});

router.post("/:complaint_id/upvote", requireDatabase, authenticateOptional, async (req, res) => {
  try {
    const voter = req.user?.email || req.ip || "guest";
    const complaint = await Complaint.findOne({ complaint_id: req.params.complaint_id });
    if (!complaint) return res.status(404).json({ message: "Complaint not found" });

    if (!(complaint.upvoted_by || []).includes(voter)) {
      complaint.upvoted_by.push(voter);
      complaint.upvote_count = (complaint.upvote_count || 1) + 1;
      await complaint.save();
    }

    const payload = redactComplaintForViewer(complaint, req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(complaint, null));
    res.json(payload);
  } catch (err) {
    res.status(500).json({ message: "Upvote failed", error: err.message });
  }
});

router.post(
  "/:complaint_id/approval",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  async (req, res) => {
    try {
      const { action, targetDepartment, note } = req.body || {};
      if (!["request", "approve", "reject"].includes(action)) {
        return res.status(400).json({ message: "Invalid approval action. Must be request, approve, or reject." });
      }
      const complaint = await Complaint.findOne({ complaint_id: req.params.complaint_id });
      if (!complaint) return res.status(404).json({ message: "Complaint not found" });

      const actor = req.user?.name || "HOD / Coordinator";
      const ts = nowIso();

      if (action === "request") {
        complaint.approval = {
          required: true,
          status: "Pending HOD Approval",
          requestedBy: actor,
          targetDepartment: targetDepartment || complaint.department,
          note: note || "Cross-department or higher-level authorization requested.",
          updatedAt: ts,
        };
        complaint.history.push({
          action: "Approval Requested",
          status: complaint.status,
          note: complaint.approval.note,
          actor,
          timestamp: ts,
        });
      } else if (action === "approve" || action === "reject") {
        if (!["HOD", "Administrator"].includes(req.user.role)) {
          return res.status(403).json({ message: "Only HOD or Administrator can approve or reject workflows" });
        }
        const nextApprovalStatus = action === "approve" ? "Approved" : "Rejected";
        complaint.approval = {
          ...(complaint.approval || {}),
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
      await writeAuditLog(req, "APPROVAL_WORKFLOW", "Complaint", complaint.complaint_id, `${action}: ${note || ""}`);
      const payload = redactComplaintForViewer(complaint, req.user);
      broadcastEvent("complaint_updated", redactComplaintForViewer(complaint, null));
      res.json(payload);
    } catch (err) {
      res.status(500).json({ message: "Approval workflow failed", error: err.message });
    }
  }
);

router.post("/:complaint_id/survey", requireDatabase, requireAuth, async (req, res) => {
  try {
    const existing = await Complaint.findOne({ complaint_id: req.params.complaint_id }).lean();
    if (!existing) return res.status(404).json({ message: "Complaint not found" });
    if (existing.status !== "Resolved") {
      return res.status(400).json({ message: "Surveys can only be submitted for resolved complaints" });
    }
    const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(req.user.role);
    const isOwner =
      (existing.reporter_user_id && existing.reporter_user_id === req.user.sub) ||
      (existing.student_email &&
        req.user.email &&
        existing.student_email.toLowerCase() === req.user.email.toLowerCase());
    if (!isStaff && !isOwner) {
      return res.status(403).json({ message: "Forbidden: only the complaint owner can rate this resolution" });
    }

    const { overall, speed, quality, courtesy, comment } = req.body || {};
    const ratingVal = Math.min(5, Math.max(1, Number(overall) || 5));
    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: req.params.complaint_id },
      {
        $set: {
          rating: ratingVal,
          survey: {
            overall: ratingVal,
            speed: Math.min(5, Math.max(1, Number(speed) || ratingVal)),
            quality: Math.min(5, Math.max(1, Number(quality) || ratingVal)),
            courtesy: Math.min(5, Math.max(1, Number(courtesy) || ratingVal)),
            comment: String(comment || "").trim(),
            submittedAt: nowIso(),
          },
        },
        $push: {
          history: {
            action: "Satisfaction Survey Submitted",
            status: "Resolved",
            note: `Overall ${ratingVal}/5${comment ? ` — "${String(comment).trim()}"` : ""}`,
            actor: req.user.name || "Student",
            timestamp: nowIso(),
          },
        },
      },
      { returnDocument: "after" }
    );

    const payload = redactComplaintForViewer(updated, req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated, null));
    res.json(payload);
  } catch (err) {
    res.status(500).json({ message: "Survey submission failed", error: err.message });
  }
});

router.post("/:complaint_id/comments", requireDatabase, requireAuth, async (req, res) => {
  try {
    const { message } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ message: "Comment message is required" });
    }
    const comment = {
      author: req.user.name || "Authenticated User",
      role: req.user.role || "Student",
      message: String(message).trim().slice(0, 1000),
      created_at: nowIso(),
    };

    const updated = await Complaint.findOneAndUpdate(
      { complaint_id: req.params.complaint_id },
      {
        $push: {
          comments: comment,
          history: {
            action: "Comment Added",
            status: "",
            note: `${comment.author} (${comment.role}): ${comment.message.slice(0, 80)}`,
            actor: comment.author,
            timestamp: comment.created_at,
          },
        },
      },
      { returnDocument: "after" }
    );

    if (!updated) return res.status(404).json({ message: "Complaint not found" });
    const payload = redactComplaintForViewer(updated, req.user);
    broadcastEvent("complaint_updated", redactComplaintForViewer(updated, null));
    res.status(201).json(payload);
  } catch (err) {
    res.status(500).json({ message: "Error adding comment", error: err.message });
  }
});

router.delete(
  "/:complaint_id",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator"),
  async (req, res) => {
    try {
      const deleted = await Complaint.findOneAndDelete({
        complaint_id: req.params.complaint_id,
      });
      if (!deleted) return res.status(404).json({ message: "Complaint not found" });
      await writeAuditLog(req, "COMPLAINT_DELETED", "Complaint", req.params.complaint_id);
      broadcastEvent("complaint_deleted", { complaint_id: req.params.complaint_id });
      res.json({
        message: "Complaint deleted successfully",
        complaint_id: req.params.complaint_id,
      });
    } catch (err) {
      res.status(500).json({ message: "Error deleting complaint", error: err.message });
    }
  }
);

module.exports = router;
