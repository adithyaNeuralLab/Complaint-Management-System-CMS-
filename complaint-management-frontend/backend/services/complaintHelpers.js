const { AuditLog, Complaint, User } = require("../models");
const { logger } = require("../utils/logger");

function todayDate() {
  return new Date().toISOString().split("T")[0];
}

function nowIso() {
  return new Date().toISOString();
}

async function writeAuditLog(req, action, targetType, targetId, details = "") {
  try {
    await AuditLog.create({
      actorId: req.user?.sub || "guest",
      actorEmail: req.user?.email || "",
      actorRole: req.user?.role || "Guest",
      action,
      targetType,
      targetId: String(targetId || ""),
      details,
      ip: req.ip || "",
    });
  } catch (err) {
    logger.error({ err, action, targetType, targetId }, "Audit log error");
  }
}

async function generateNextComplaintId() {
  const existing = await Complaint.find({}, { complaint_id: 1 }).lean();
  const maxNum = existing.reduce((max, item) => {
    const match = String(item.complaint_id || "").match(/^C(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `C${String(maxNum + 1).padStart(3, "0")}`;
}

async function pickBalancedAssignee(department, category, cfg) {
  const deptSpec = (cfg.departments || []).find(
    (d) => d.name === department || d.category === category
  );
  const targetDept = department || deptSpec?.name || "General Administration";

  const availableStaff = await User.find({
    role: { $in: ["Department Coordinator", "HOD"] },
    isAvailable: true,
    ...(targetDept ? { department: targetDept } : {}),
  }).lean();

  if (availableStaff.length === 0) {
    return {
      assigned_to: deptSpec?.coordinator || "College Administration",
      assigned_user_email: "",
      department: targetDept,
    };
  }

  const openComplaints = await Complaint.find(
    { status: { $ne: "Resolved" }, is_archived: { $ne: true } },
    { assigned_to: 1 }
  ).lean();

  const loadMap = new Map();
  for (const c of openComplaints) {
    loadMap.set(c.assigned_to, (loadMap.get(c.assigned_to) || 0) + 1);
  }

  availableStaff.sort(
    (a, b) => (loadMap.get(a.name) || 0) - (loadMap.get(b.name) || 0)
  );
  const chosen = availableStaff[0];
  return {
    assigned_to: chosen.name,
    assigned_user_email: chosen.email,
    department: targetDept,
  };
}

function isPrivilegeStaff(viewer) {
  return ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    viewer?.role
  );
}

function isComplaintOwner(doc, viewer) {
  return Boolean(
    viewer?.sub &&
      ((doc.reporter_user_id && doc.reporter_user_id === viewer.sub) ||
        (doc.student_email &&
          viewer.email &&
          doc.student_email.toLowerCase() === viewer.email.toLowerCase()))
  );
}

function canViewerAccessConfidential(doc, viewer) {
  if (!doc.is_confidential) return true;
  if (["HOD", "Administrator", "Super Administrator"].includes(viewer?.role)) return true;
  if (isComplaintOwner(doc, viewer)) return true;
  if (
    viewer?.role === "Department Coordinator" &&
    viewer?.email &&
    doc.assigned_user_email &&
    doc.assigned_user_email.toLowerCase() === viewer.email.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function redactComplaintForViewer(complaint, viewer) {
  const doc = complaint.toObject ? complaint.toObject() : { ...complaint };
  const isStaff = isPrivilegeStaff(viewer);
  const isAdmin = ["Administrator", "Super Administrator"].includes(viewer?.role);
  const isOwner = isComplaintOwner(doc, viewer);

  if (doc.is_anonymous && !isAdmin && !isOwner) {
    doc.student_name = doc.anon_alias || "Anonymous Reporter";
    doc.student_id = "PROTECTED";
    doc.student_email = "";
    doc.student_phone = "";
  } else if (!isStaff && !isOwner) {
    doc.student_email = "";
    doc.student_phone = "";
  }

  if (!isStaff && !isOwner) {
    delete doc.parent_access_code;
  }

  if (!isStaff) {
    delete doc.upvoted_by;
    delete doc.assigned_user_email;
  }

  return doc;
}

function sortComplaintsNaturally(list, sortBy = "complaint_id", order = "asc") {
  const dir = order === "desc" ? -1 : 1;
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  const priorityRank = { High: 3, Medium: 2, Low: 1 };
  const statusRank = { Pending: 1, "In Progress": 2, Escalated: 3, Resolved: 4 };

  return [...list].sort((a, b) => {
    if (sortBy === "priority") {
      return dir * ((priorityRank[a.priority] || 0) - (priorityRank[b.priority] || 0));
    }
    if (sortBy === "status") {
      return dir * ((statusRank[a.status] || 0) - (statusRank[b.status] || 0));
    }
    if (sortBy === "priority_score") {
      return dir * ((a.priority_score || 0) - (b.priority_score || 0));
    }
    return dir * collator.compare(String(a[sortBy] || ""), String(b[sortBy] || ""));
  });
}

function sanitizeAttachments(rawAttachments) {
  if (!Array.isArray(rawAttachments)) return [];
  return rawAttachments
    .filter((att) => att && typeof att === "object" && typeof att.url === "string")
    .filter((att) => /^(\/uploads\/|https:\/\/)/i.test(att.url.trim()))
    .slice(0, 5)
    .map((att) => ({
      filename: String(att.filename || "").slice(0, 200),
      originalName: String(att.originalName || "attachment").slice(0, 200),
      mimeType: String(att.mimeType || "application/octet-stream").slice(0, 120),
      size: Math.max(0, Number(att.size) || 0),
      url: att.url.trim(),
      uploadedAt: String(att.uploadedAt || nowIso()),
      sha256: String(att.sha256 || "").slice(0, 64),
      version: Math.max(1, Number(att.version) || 1),
      accessLevel: ["public", "internal", "restricted"].includes(att.accessLevel)
        ? att.accessLevel
        : "internal",
      aiMediaTags: Array.isArray(att.aiMediaTags) ? att.aiMediaTags.map(String).slice(0, 6) : [],
    }));
}

module.exports = {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
  pickBalancedAssignee,
  isPrivilegeStaff,
  canViewerAccessConfidential,
  redactComplaintForViewer,
  sortComplaintsNaturally,
  sanitizeAttachments,
};
