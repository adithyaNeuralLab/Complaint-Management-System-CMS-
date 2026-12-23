import type { Request } from "express";
import {
  AuditLog,
  Complaint,
  User,
  type IAttachment,
  type IComplaint,
  type ISystemConfig,
} from "../models";
import { logger } from "../utils/logger";
import { decryptSensitiveComplaintData } from "./security/fieldEncryptionService";

export interface ViewerIdentity {
  sub?: string;
  email?: string;
  role?: string;
}

export interface BalancedAssignee {
  assigned_to: string;
  assigned_user_email: string;
  department: string;
}

export function todayDate(): string {
  return new Date().toISOString().split("T")[0];
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function writeAuditLog(
  req: Request,
  action: string,
  targetType: string,
  targetId: string,
  details = ""
): Promise<void> {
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

export async function generateNextComplaintId(): Promise<string> {
  const existing = await Complaint.find({}, { complaint_id: 1 }).lean();
  const maxNum = existing.reduce((max, item) => {
    const match = String(item.complaint_id || "").match(/^C(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `C${String(maxNum + 1).padStart(3, "0")}`;
}

export async function pickBalancedAssignee(
  department: string,
  category: string,
  cfg: Pick<ISystemConfig, "departments">
): Promise<BalancedAssignee> {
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

  const loadMap = new Map<string, number>();
  for (const c of openComplaints) {
    loadMap.set(c.assigned_to, (loadMap.get(c.assigned_to) || 0) + 1);
  }

  availableStaff.sort((a, b) => (loadMap.get(a.name) || 0) - (loadMap.get(b.name) || 0));
  const chosen = availableStaff[0];
  return {
    assigned_to: chosen.name,
    assigned_user_email: chosen.email,
    department: targetDept,
  };
}

export function isPrivilegeStaff(viewer?: ViewerIdentity | null): boolean {
  return ["Department Coordinator", "HOD", "Administrator", "Super Administrator"].includes(
    viewer?.role || ""
  );
}

export function isComplaintOwner(
  doc: Partial<Pick<IComplaint, "reporter_user_id" | "student_email">>,
  viewer?: ViewerIdentity | null
): boolean {
  return Boolean(
    viewer?.sub &&
      ((doc.reporter_user_id && doc.reporter_user_id === viewer.sub) ||
        (doc.student_email &&
          viewer.email &&
          doc.student_email.toLowerCase() === viewer.email.toLowerCase()))
  );
}

export function canViewerAccessConfidential(
  doc: Partial<
    Pick<
      IComplaint,
      "is_confidential" | "reporter_user_id" | "student_email" | "assigned_user_email"
    >
  >,
  viewer?: ViewerIdentity | null
): boolean {
  if (!doc.is_confidential) return true;
  if (["HOD", "Administrator", "Super Administrator"].includes(viewer?.role || "")) return true;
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

export function redactComplaintForViewer<T extends Partial<IComplaint>>(
  complaint: T & { toObject?: () => T },
  viewer?: ViewerIdentity | null
): T {
  const rawDoc = (
    typeof complaint.toObject === "function" ? complaint.toObject() : { ...complaint }
  ) as T;
  const doc = decryptSensitiveComplaintData(rawDoc);
  const isStaff = isPrivilegeStaff(viewer);
  const isAdmin = ["Administrator", "Super Administrator"].includes(viewer?.role || "");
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

  // Never expose anonymous token hashes or encrypted contact channels to any viewer
  delete doc.anonymous_token_hash;
  delete doc.anonymous_contact_encrypted;

  if (!isStaff) {
    delete doc.upvoted_by;
    delete doc.assigned_user_email;
    if (Array.isArray(doc.comments)) {
      doc.comments = doc.comments.filter((c) => c.visibility !== "internal");
    }
  }

  return doc;
}

export function sortComplaintsNaturally<T extends object>(
  list: T[],
  sortBy = "complaint_id",
  order: "asc" | "desc" | string = "asc"
): T[] {
  const dir = order === "desc" ? -1 : 1;
  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });
  const priorityRank: Record<string, number> = { High: 3, Medium: 2, Low: 1 };
  const statusRank: Record<string, number> = {
    Pending: 1,
    "In Progress": 2,
    Escalated: 3,
    Resolved: 4,
  };

  return [...list].sort((a, b) => {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    if (sortBy === "priority") {
      return (
        dir * ((priorityRank[String(recA.priority)] || 0) - (priorityRank[String(recB.priority)] || 0))
      );
    }
    if (sortBy === "status") {
      return (
        dir * ((statusRank[String(recA.status)] || 0) - (statusRank[String(recB.status)] || 0))
      );
    }
    if (sortBy === "priority_score") {
      return dir * ((Number(recA.priority_score) || 0) - (Number(recB.priority_score) || 0));
    }
    return dir * collator.compare(String(recA[sortBy] || ""), String(recB[sortBy] || ""));
  });
}

export function sanitizeAttachments(rawAttachments: unknown): IAttachment[] {
  if (!Array.isArray(rawAttachments)) return [];
  return rawAttachments
    .filter(
      (att): att is Record<string, unknown> & { url: string } =>
        Boolean(att) && typeof att === "object" && typeof (att as { url?: unknown }).url === "string"
    )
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
      accessLevel:
        att.accessLevel === "public" ||
        att.accessLevel === "internal" ||
        att.accessLevel === "restricted"
          ? att.accessLevel
          : "internal",
      aiMediaTags: Array.isArray(att.aiMediaTags) ? att.aiMediaTags.map(String).slice(0, 6) : [],
    }));
}
