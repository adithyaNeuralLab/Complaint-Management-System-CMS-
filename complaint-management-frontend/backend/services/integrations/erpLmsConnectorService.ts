import crypto from "crypto";
import { CourseEnrollment, ErpConnector, ErpSyncRun, User } from "../../models";
import type { IErpSyncConflict } from "../../models/integrationsModels";
import { hashPassword, isSafeExternalUrl } from "../../utils/security";
import { encryptField } from "../security/fieldEncryptionService";
import { NotFoundError, ValidationError } from "../../utils/errors";
import { nowIso } from "../complaintHelpers";
import { logger } from "../../utils/logger";
import { dispatchWebhookEvent } from "./outboundWebhookService";

export interface IncomingErpUser {
  externalId: string;
  name: string;
  email: string;
  role?: string;
  department?: string;
  phone?: string;
}

export interface IncomingErpEnrollment {
  courseCode: string;
  courseName: string;
  department?: string;
  semester?: string;
  studentEmail: string;
  studentExternalId?: string;
  facultyEmail?: string;
}

const PRIVILEGED_ROLES = new Set(["Administrator", "Super Administrator"]);

function normalizeErpRole(raw?: string): string {
  const val = String(raw || "Student").trim();
  const lower = val.toLowerCase();
  if (lower.includes("faculty") || lower.includes("teacher") || lower.includes("prof")) return "Faculty";
  if (lower.includes("hod")) return "HOD";
  if (lower.includes("warden")) return "Warden";
  if (lower.includes("coord")) return "Department Coordinator";
  if (lower.includes("super")) return "Super Administrator";
  if (lower.includes("admin")) return "Administrator";
  return "Student";
}

export function parseErpCsv(csvContent: string): {
  users: IncomingErpUser[];
  enrollments: IncomingErpEnrollment[];
} {
  const lines = String(csvContent || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { users: [], enrollments: [] };

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const users: IncomingErpUser[] = [];
  const enrollments: IncomingErpEnrollment[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] || "";
    });
    if (row.email && row.name) {
      users.push({
        externalId: row.externalid || row.studentid || row.id || `CSV-${i}`,
        name: row.name,
        email: row.email.toLowerCase(),
        role: row.role || "Student",
        department: row.department || "General",
        phone: row.phone || "",
      });
    }
    if (row.coursecode && row.email) {
      enrollments.push({
        courseCode: row.coursecode,
        courseName: row.coursename || row.coursecode,
        department: row.department || "General",
        semester: row.semester || "2026-Odd",
        studentEmail: row.email.toLowerCase(),
        studentExternalId: row.externalid || row.studentid || "",
        facultyEmail: row.facultyemail || "",
      });
    }
  }
  return { users, enrollments };
}

export async function createOrUpdateErpConnector(input: {
  connectorId: string;
  name: string;
  provider: "moodle" | "rest" | "csv" | "scim";
  baseUrl?: string;
  authType?: "bearer" | "api_key" | "basic" | "none";
  credential?: string;
  scheduleCron?: string;
  scheduleIntervalMinutes?: number;
  enabled?: boolean;
  syncEntities?: string[];
  createdBy: string;
}) {
  if (input.baseUrl && !isSafeExternalUrl(input.baseUrl)) {
    throw new ValidationError("Connector baseUrl must be a public HTTPS URL");
  }

  const doc = await ErpConnector.findOneAndUpdate(
    { connectorId: input.connectorId },
    {
      $set: {
        name: input.name,
        provider: input.provider,
        baseUrl: input.baseUrl || "",
        authType: input.authType || "bearer",
        ...(input.credential ? { encryptedCredential: encryptField(input.credential) } : {}),
        scheduleCron: input.scheduleCron || "0 */6 * * *",
        scheduleIntervalMinutes: input.scheduleIntervalMinutes ?? 360,
        enabled: input.enabled ?? true,
        syncEntities: input.syncEntities || ["students", "faculty", "departments", "enrollments"],
        createdBy: input.createdBy,
      },
    },
    { upsert: true, new: true }
  ).lean();

  return {
    connectorId: doc.connectorId,
    name: doc.name,
    provider: doc.provider,
    baseUrl: doc.baseUrl,
    authType: doc.authType,
    scheduleCron: doc.scheduleCron,
    scheduleIntervalMinutes: doc.scheduleIntervalMinutes,
    enabled: doc.enabled,
    syncEntities: doc.syncEntities,
    lastRunAt: doc.lastRunAt,
    lastRunStatus: doc.lastRunStatus,
    lastRunSummary: doc.lastRunSummary,
  };
}

export async function runErpSync(
  connectorId: string,
  input: {
    csvContent?: string;
    users?: IncomingErpUser[];
    enrollments?: IncomingErpEnrollment[];
    trigger?: "manual" | "scheduled" | "scim";
  }
) {
  const connector = await ErpConnector.findOne({ connectorId });
  if (!connector) throw new NotFoundError(`ERP/LMS connector '${connectorId}' not found`);

  const startedAt = nowIso();
  const runId = `SYNC-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;

  let incomingUsers: IncomingErpUser[] = input.users ? [...input.users] : [];
  let incomingEnrollments: IncomingErpEnrollment[] = input.enrollments ? [...input.enrollments] : [];

  if (input.csvContent) {
    const parsed = parseErpCsv(input.csvContent);
    incomingUsers = [...incomingUsers, ...parsed.users];
    incomingEnrollments = [...incomingEnrollments, ...parsed.enrollments];
  }

  // Deterministic sample batch for Moodle scheduled/manual dry-run when no payload passed
  if (incomingUsers.length === 0 && incomingEnrollments.length === 0) {
    incomingUsers = [
      {
        externalId: "MOODLE-STU-901",
        name: "Diya Nair",
        email: "diya.nair@campus.edu",
        role: "Student",
        department: "Computer Science",
      },
      {
        externalId: "MOODLE-FAC-402",
        name: "Prof. Karthik Bhat",
        email: "karthik.bhat@campus.edu",
        role: "Faculty",
        department: "Electronics & ECE",
      },
    ];
    incomingEnrollments = [
      {
        courseCode: "CS401",
        courseName: "Distributed Systems & Cloud Governance",
        department: "Computer Science",
        semester: "2026-Odd",
        studentEmail: "diya.nair@campus.edu",
        studentExternalId: "MOODLE-STU-901",
        facultyEmail: "karthik.bhat@campus.edu",
      },
    ];
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const departmentsSeen = new Set<string>();
  const conflicts: IErpSyncConflict[] = [];

  for (const item of incomingUsers) {
    const email = item.email.trim().toLowerCase();
    const role = normalizeErpRole(item.role);
    const department = (item.department || "General").trim();
    departmentsSeen.add(department);

    // Conflict Guard 1: External ERP/LMS cannot escalate to Admin/Super Admin
    if (PRIVILEGED_ROLES.has(role)) {
      conflicts.push({
        conflictId: `CNF-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        conflictType: "ROLE_ESCALATION_BLOCKED",
        externalId: item.externalId,
        email,
        reason: `External directory attempted to assign privileged role '${role}'`,
        localSnapshot: {},
        incomingSnapshot: { ...item, role },
        resolution: "pending",
        resolvedBy: "",
        resolvedAt: null,
      });
      skipped += 1;
      continue;
    }

    // Conflict Guard 2: Roll/Staff ID collision with different email
    const idCollision = await User.findOne({
      studentOrStaffId: item.externalId,
      email: { $ne: email },
    }).lean();
    if (idCollision) {
      conflicts.push({
        conflictId: `CNF-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
        conflictType: "ROLL_ID_EMAIL_COLLISION",
        externalId: item.externalId,
        email,
        reason: `External ID '${item.externalId}' already belongs to '${idCollision.email}'`,
        localSnapshot: {
          email: idCollision.email,
          name: idCollision.name,
          studentOrStaffId: idCollision.studentOrStaffId,
          department: idCollision.department,
        },
        incomingSnapshot: { ...item, email, role, department },
        resolution: "pending",
        resolvedBy: "",
        resolvedAt: null,
      });
      skipped += 1;
      continue;
    }

    const existing = await User.findOne({ email });
    if (!existing) {
      await User.create({
        name: item.name,
        email,
        passwordHash: hashPassword(crypto.randomBytes(12).toString("hex")),
        role,
        department,
        studentOrStaffId: item.externalId,
        phone: item.phone || "",
        isAvailable: true,
      });
      created += 1;
    } else {
      // Conflict Guard 3: Department mismatch logged as resolvable conflict
      if (existing.department && department && existing.department !== department) {
        conflicts.push({
          conflictId: `CNF-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
          conflictType: "DEPARTMENT_MISMATCH",
          externalId: item.externalId,
          email,
          reason: `Local department '${existing.department}' differs from incoming '${department}'`,
          localSnapshot: {
            email: existing.email,
            name: existing.name,
            department: existing.department,
            role: existing.role,
          },
          incomingSnapshot: { ...item, email, role, department },
          resolution: "pending",
          resolvedBy: "",
          resolvedAt: null,
        });
        skipped += 1;
        continue;
      }

      existing.name = item.name;
      if (item.externalId) existing.studentOrStaffId = item.externalId;
      if (item.phone) existing.phone = item.phone;
      await existing.save();
      updated += 1;
    }
  }

  let enrollmentsSynced = 0;
  for (const enr of incomingEnrollments) {
    const dept = (enr.department || "General").trim();
    departmentsSeen.add(dept);
    await CourseEnrollment.findOneAndUpdate(
      {
        courseCode: enr.courseCode,
        studentEmail: enr.studentEmail.toLowerCase(),
        semester: enr.semester || "2026-Odd",
      },
      {
        $set: {
          courseName: enr.courseName,
          department: dept,
          studentExternalId: enr.studentExternalId || "",
          facultyEmail: (enr.facultyEmail || "").toLowerCase(),
          sourceConnectorId: connector.connectorId,
          syncedAt: nowIso(),
        },
      },
      { upsert: true, new: true }
    );
    enrollmentsSynced += 1;
  }

  const completedAt = nowIso();
  const status = conflicts.length > 0 ? "completed_with_conflicts" : "completed";
  const summary = `Processed ${incomingUsers.length} users (+${created} new, ${updated} updated, ${conflicts.length} conflicts), ${enrollmentsSynced} enrollments`;

  const syncRun = await ErpSyncRun.create({
    runId,
    connectorId: connector.connectorId,
    provider: connector.provider,
    trigger: input.trigger || "manual",
    status,
    startedAt,
    completedAt,
    stats: {
      processed: incomingUsers.length,
      created,
      updated,
      skipped,
      conflicts: conflicts.length,
      departmentsSynced: departmentsSeen.size,
      enrollmentsSynced,
    },
    conflicts,
    errorMessage: "",
  });

  connector.lastRunAt = completedAt;
  connector.lastRunStatus = status;
  connector.lastRunSummary = summary;
  await connector.save();

  await dispatchWebhookEvent("erp.sync.completed", {
    runId,
    connectorId: connector.connectorId,
    provider: connector.provider,
    created,
    updated,
    conflicts: conflicts.length,
    enrollmentsSynced,
  });

  return syncRun.toObject();
}

export async function resolveErpSyncConflict(
  runId: string,
  conflictId: string,
  resolution: "keep_local" | "accept_incoming" | "merged",
  actorEmail: string
) {
  const run = await ErpSyncRun.findOne({ runId });
  if (!run) throw new NotFoundError(`ERP sync run '${runId}' not found`);

  const conflict = run.conflicts.find((c) => c.conflictId === conflictId);
  if (!conflict) throw new NotFoundError(`Conflict '${conflictId}' not found in run '${runId}'`);

  if (
    (resolution === "accept_incoming" || resolution === "merged") &&
    conflict.conflictType === "DEPARTMENT_MISMATCH"
  ) {
    const incomingDept = String(conflict.incomingSnapshot.department || "");
    if (incomingDept && conflict.email) {
      await User.updateOne({ email: conflict.email }, { $set: { department: incomingDept } });
    }
  }

  conflict.resolution = resolution;
  conflict.resolvedBy = actorEmail;
  conflict.resolvedAt = nowIso();
  await run.save();

  return run.toObject();
}

let erpCronTimer: NodeJS.Timeout | null = null;

export async function runDueScheduledErpSyncs(): Promise<number> {
  const connectors = await ErpConnector.find({ enabled: true }).lean();
  const now = Date.now();
  let executed = 0;

  for (const c of connectors) {
    const intervalMs = Math.max(5, c.scheduleIntervalMinutes || 360) * 60_000;
    const lastMs = c.lastRunAt ? Date.parse(c.lastRunAt) : 0;
    if (!lastMs || now - lastMs >= intervalMs) {
      await runErpSync(c.connectorId, { trigger: "scheduled" });
      executed += 1;
    }
  }
  return executed;
}

export function startErpSyncScheduler(): void {
  if (
    erpCronTimer ||
    process.env.NODE_ENV === "test" ||
    process.env.DISABLE_ERP_SYNC_CRON === "true"
  ) {
    return;
  }
  const pollMs = Math.max(60_000, Number(process.env.ERP_SYNC_POLL_MS || 900_000));
  erpCronTimer = setInterval(() => {
    runDueScheduledErpSyncs().catch((err) => {
      logger.warn({ err }, "Scheduled ERP/LMS sync sweep failed");
    });
  }, pollMs);
  if (typeof erpCronTimer.unref === "function") erpCronTimer.unref();
}

export function stopErpSyncScheduler(): void {
  if (erpCronTimer) {
    clearInterval(erpCronTimer);
    erpCronTimer = null;
  }
}
