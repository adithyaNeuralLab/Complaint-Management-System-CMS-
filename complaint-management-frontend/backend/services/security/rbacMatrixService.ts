import type { NextFunction, Request, Response } from "express";
import { RoleDefinition, type IRoleDefinition } from "../../models";
import { AuthError, ForbiddenError } from "../../utils/errors";

export interface PermissionMeta {
  key: string;
  group: string;
  label: string;
  description: string;
}

export const PERMISSIONS_CATALOG: PermissionMeta[] = [
  { key: "complaint.create", group: "Complaints", label: "Create Complaint", description: "Submit new campus complaints" },
  { key: "complaint.view_own", group: "Complaints", label: "View Own Complaints", description: "View complaints filed by self" },
  { key: "complaint.view_dept", group: "Complaints", label: "View Department Queue", description: "View complaints assigned to own department" },
  { key: "complaint.view_all", group: "Complaints", label: "View All Campus Tickets", description: "View complaints across all departments" },
  { key: "complaint.view_confidential", group: "Complaints", label: "View Confidential Cases", description: "Access & decrypt restricted confidential tickets" },
  { key: "complaint.reassign", group: "Complaints", label: "Reassign Officer", description: "Reassign tickets to another officer or department" },
  { key: "complaint.resolve", group: "Complaints", label: "Resolve & Escalate", description: "Update ticket status, resolve, or escalate" },
  { key: "complaint.delete", group: "Complaints", label: "Delete Complaints", description: "Permanently delete complaint records" },
  { key: "complaint.internal_notes", group: "Collaboration", label: "Internal Staff Notes", description: "Post and read staff-only internal ticket notes" },
  { key: "triage.manage", group: "Triage & AI", label: "Manage Smart Triage", description: "Run incident clustering, smart assignment, and triage rules" },
  { key: "ai.configure", group: "Triage & AI", label: "Configure External AI", description: "Toggle external LLM providers and re-index RAG" },
  { key: "report.view", group: "Analytics", label: "View BI Dashboards", description: "View analytics dashboards, forecasts, and NL queries" },
  { key: "report.export", group: "Analytics", label: "Export Reports", description: "Export CSV/Excel/PDF/JSON snapshots and compliance audits" },
  { key: "report.schedule", group: "Analytics", label: "Schedule Cron Reports", description: "Create and dispatch automated HOD/Admin email reports" },
  { key: "budget.view", group: "Governance", label: "View Dept Budgets", description: "Inspect department maintenance budget allocations" },
  { key: "budget.sign", group: "Governance", label: "E-Sign Budgets", description: "Approve and digitally e-sign department maintenance budgets" },
  { key: "governance.manage", group: "Governance", label: "Manage Assets & Polls", description: "Create/update campus assets, appointments, and polls" },
  { key: "notification.manage_templates", group: "Notifications", label: "Manage Notification Templates", description: "Edit multilingual templates and replay DLQ failed jobs" },
  { key: "audit.view", group: "Security & Audit", label: "View Audit Logs", description: "Inspect security audit trail" },
  { key: "audit.verify", group: "Security & Audit", label: "Verify Hash-Chain Audit", description: "Run cryptographic audit log chain integrity verification" },
  { key: "privacy.approve_erasure", group: "Privacy (DPDP/GDPR)", label: "Approve Erasure Requests", description: "Approve or reject Right to Erasure anonymization requests" },
  { key: "privacy.run_retention", group: "Privacy (DPDP/GDPR)", label: "Run Data Retention Purge", description: "Configure retention windows and execute automatic purge jobs" },
  { key: "security.manage_rbac", group: "Security & Audit", label: "Manage Permission Matrix", description: "Create custom roles and edit per-permission toggles (Super Admin)" },
  { key: "security.rotate_keys", group: "Security & Audit", label: "Rotate Encryption Keys", description: "Rotate AES-256-GCM field-level encryption keys and IP/CSP rules" },
  { key: "hostel.manage", group: "Campus Services", label: "Manage Hostel Rooms", description: "Manage hostel block/room registry and approve room-change requests" },
  { key: "hostel.approve_pass", group: "Campus Services", label: "Approve Leave/Night-Out Passes", description: "Approve or reject night-out & home leave passes with parent alerts" },
  { key: "hostel.log_visitor", group: "Campus Services", label: "Log Hostel Visitors", description: "Record visitor check-in and check-out entries" },
  { key: "mess.manage", group: "Campus Services", label: "Manage Mess & Hygiene", description: "Update weekly mess menus and submit hygiene inspection checklists" },
  { key: "transport.manage", group: "Campus Services", label: "Manage Bus Routes", description: "Create/update campus shuttle routes and schedules" },
  { key: "lostfound.verify_claim", group: "Campus Services", label: "Verify Lost & Found Claims", description: "Verify ownership proof, approve returns, and run item expiry" },
  { key: "statutory.view_cases", group: "Statutory Cells", label: "View Anti-Ragging/ICC/SC-ST Cases", description: "Strictly restricted access to confidential statutory committee cases" },
  { key: "statutory.manage_cases", group: "Statutory Cells", label: "Manage Statutory Hearings", description: "Update inquiry stages, hearing notes, and mandatory timeline actions" },
  { key: "statutory.evidence_vault", group: "Statutory Cells", label: "Access Statutory Evidence Vault", description: "Upload and inspect SHA-256 verified encrypted statutory evidence" },
  { key: "statutory.compliance_report", group: "Statutory Cells", label: "Generate Statutory Reports", description: "Generate UGC Anti-Ragging, POSH ICC, and SC-ST periodic compliance reports" },
];

export const ALL_PERMISSION_KEYS = PERMISSIONS_CATALOG.map((p) => p.key);

export const DEFAULT_ROLE_DEFINITIONS: IRoleDefinition[] = [
  {
    name: "Student",
    description: "Campus student — submit and track own complaints, vote on polls, manage own privacy.",
    isSystem: true,
    permissions: ["complaint.create", "complaint.view_own", "report.view"],
    updatedBy: "System Migration",
  },
  {
    name: "Parent",
    description: "Verified guardian — consent-scoped tracking of linked student grievances.",
    isSystem: true,
    permissions: ["complaint.view_own"],
    updatedBy: "System Migration",
  },
  {
    name: "Faculty",
    description: "Academic faculty — file complaints, track department notices, view campus dashboards.",
    isSystem: true,
    permissions: ["complaint.create", "complaint.view_own", "report.view", "budget.view"],
    updatedBy: "System Migration",
  },
  {
    name: "Department Coordinator",
    description: "Department responder — triage, resolve, internal notes, and department reports.",
    isSystem: true,
    permissions: [
      "complaint.create",
      "complaint.view_own",
      "complaint.view_dept",
      "complaint.reassign",
      "complaint.resolve",
      "complaint.internal_notes",
      "triage.manage",
      "report.view",
      "report.export",
      "budget.view",
      "governance.manage",
      "mess.manage",
      "transport.manage",
      "lostfound.verify_claim",
    ],
    updatedBy: "System Migration",
  },
  {
    name: "Warden",
    description: "Hostel Warden — manages hostel rooms, room-change requests, visitor logs, leave/night-out passes with parent alerts, and Lost & Found claims.",
    isSystem: true,
    permissions: [
      "complaint.create",
      "complaint.view_own",
      "complaint.view_dept",
      "complaint.resolve",
      "complaint.internal_notes",
      "report.view",
      "hostel.manage",
      "hostel.approve_pass",
      "hostel.log_visitor",
      "mess.manage",
      "lostfound.verify_claim",
    ],
    updatedBy: "System Migration",
  },
  {
    name: "Statutory Committee",
    description: "Dedicated Anti-Ragging / ICC (POSH) / SC-ST Cell Member — strictly isolated confidential case management, evidence vault, mandatory timelines & compliance reports.",
    isSystem: true,
    permissions: [
      "complaint.view_own",
      "report.view",
      "statutory.view_cases",
      "statutory.manage_cases",
      "statutory.evidence_vault",
      "statutory.compliance_report",
    ],
    updatedBy: "System Migration",
  },
  {
    name: "HOD",
    description: "Head of Department — oversees department escalations, confidential cases, budgets, and scheduled reports.",
    isSystem: true,
    permissions: [
      "complaint.create",
      "complaint.view_own",
      "complaint.view_dept",
      "complaint.view_all",
      "complaint.view_confidential",
      "complaint.reassign",
      "complaint.resolve",
      "complaint.internal_notes",
      "triage.manage",
      "report.view",
      "report.export",
      "report.schedule",
      "budget.view",
      "budget.sign",
      "governance.manage",
      "audit.view",
    ],
    updatedBy: "System Migration",
  },
  {
    name: "Administrator",
    description: "Campus Administrator — full grievance, privacy, audit, notification, and operational control (isolated from Statutory Cell evidence vault).",
    isSystem: true,
    permissions: ALL_PERMISSION_KEYS.filter(
      (k) =>
        k !== "security.manage_rbac" &&
        k !== "statutory.view_cases" &&
        k !== "statutory.manage_cases" &&
        k !== "statutory.evidence_vault"
    ),
    updatedBy: "System Migration",
  },
  {
    name: "Super Administrator",
    description: "Multi-campus Super Admin — unrestricted permissions including custom role & key-rotation governance.",
    isSystem: true,
    permissions: [...ALL_PERMISSION_KEYS],
    updatedBy: "System Migration",
  },
];

const DEFAULT_ROLE_MAP = new Map<string, string[]>(
  DEFAULT_ROLE_DEFINITIONS.map((r) => [r.name, r.permissions])
);

export async function ensureDefaultRolesMigrated(): Promise<{ created: number; total: number }> {
  let created = 0;
  for (const def of DEFAULT_ROLE_DEFINITIONS) {
    const existing = await RoleDefinition.findOne({ name: def.name }).lean();
    if (!existing) {
      await RoleDefinition.create(def);
      created += 1;
    }
  }
  const total = await RoleDefinition.countDocuments();
  return { created, total };
}

export async function getEffectivePermissions(roleName: string): Promise<string[]> {
  if (!roleName) return [];
  if (roleName === "Super Administrator") {
    const custom = await RoleDefinition.findOne({ name: "Super Administrator" }).lean();
    if (custom && Array.isArray(custom.permissions) && custom.permissions.length > 0) {
      return Array.from(new Set([...custom.permissions, "security.manage_rbac"]));
    }
    return [...ALL_PERMISSION_KEYS];
  }

  const dbRole = await RoleDefinition.findOne({ name: roleName }).lean();
  if (dbRole) {
    return dbRole.permissions || [];
  }
  return DEFAULT_ROLE_MAP.get(roleName) || [];
}

export async function hasPermission(roleName: string, permission: string): Promise<boolean> {
  const perms = await getEffectivePermissions(roleName);
  return perms.includes(permission);
}

export function requirePermission(permission: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      next(new AuthError());
      return;
    }
    try {
      const allowed = await hasPermission(req.user.role, permission);
      if (!allowed) {
        next(
          new ForbiddenError(
            `Role '${req.user.role}' lacks required permission '${permission}'`
          )
        );
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
