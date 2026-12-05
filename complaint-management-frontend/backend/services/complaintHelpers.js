const { AuditLog, Complaint, User } = require("../models");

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
    console.error("Audit log error:", err.message);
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

function redactComplaintForViewer(complaint, viewer) {
  const doc = complaint.toObject ? complaint.toObject() : { ...complaint };
  const isStaff = ["Department Coordinator", "HOD", "Administrator"].includes(viewer?.role);
  const isAdmin = viewer?.role === "Administrator";
  const isOwner = Boolean(
    viewer?.sub &&
      ((doc.reporter_user_id && doc.reporter_user_id === viewer.sub) ||
        (doc.student_email && viewer.email && doc.student_email.toLowerCase() === viewer.email.toLowerCase()))
  );

  if (doc.is_anonymous && !isAdmin && !isOwner) {
    doc.student_name = doc.anon_alias || "Anonymous Reporter";
    doc.student_id = "PROTECTED";
    doc.student_email = "";
    doc.student_phone = "";
  } else if (!isStaff && !isOwner) {
    doc.student_email = "";
    doc.student_phone = "";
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
    }));
}

module.exports = {
  todayDate,
  nowIso,
  writeAuditLog,
  generateNextComplaintId,
  pickBalancedAssignee,
  redactComplaintForViewer,
  sortComplaintsNaturally,
  sanitizeAttachments,
};
