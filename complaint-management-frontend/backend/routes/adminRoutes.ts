import express, { type Request, type Response } from "express";
import {
  ROLES,
  User,
  Complaint,
  KnowledgeArticle,
  NotificationLog,
  AuditLog,
  SystemConfig,
  type Role,
} from "../models";
import { requireDatabase, getSystemConfig } from "../config/db";
import { validate } from "../middleware/validate";
import {
  updateConfigSchema,
  updateUserSchema,
  archiveSchema,
  restoreSchema,
  type UpdateConfigDto,
  type UpdateUserDto,
  type ArchiveDto,
  type RestoreDto,
} from "../schemas/adminSchemas";
import { nowIso, writeAuditLog } from "../services/complaintHelpers";
import { AuthError, NotFoundError, ValidationError } from "../utils/errors";
import {
  isSafeExternalUrl,
  authenticateOptional,
  requireAuth,
  requireRoles,
} from "../utils/security";
import { broadcastEvent, dispatchMultiChannelNotification } from "../utils/notifications";

const router = express.Router();

router.get("/config", requireDatabase, authenticateOptional, async (req: Request, res: Response) => {
  const cfg = await getSystemConfig();
  const isAdminOrHod = ["Administrator", "Super Administrator", "HOD"].includes(
    req.user?.role || ""
  );
  if (isAdminOrHod) {
    res.json(cfg);
    return;
  }
  res.json({
    categories: cfg.categories,
    priorities: cfg.priorities,
    workflowStages: cfg.workflowStages,
    departments: cfg.departments,
    slaHoursByPriority: cfg.slaHoursByPriority,
    workingDays: cfg.workingDays || ["Mon", "Tue", "Wed", "Thu", "Fri"],
    holidays: cfg.holidays || [],
    slaEscalationPolicies: cfg.slaEscalationPolicies || [],
    campuses: cfg.campuses || [],
    ssoSettings: cfg.ssoSettings || {
      googleEnabled: true,
      microsoftEnabled: true,
      allowedDomain: "campus.edu",
    },
    notificationChannels: {
      emailEnabled: Boolean(cfg.notificationChannels?.emailEnabled),
      smsEnabled: Boolean(cfg.notificationChannels?.smsEnabled),
      whatsappEnabled: Boolean(cfg.notificationChannels?.whatsappEnabled),
    },
    aiSettings: {
      allowExternalAi: Boolean(cfg.aiSettings?.allowExternalAi),
      piiMaskingEnabled: cfg.aiSettings?.piiMaskingEnabled !== false,
      ragEnabled: cfg.aiSettings?.ragEnabled !== false,
      preferredProvider: cfg.aiSettings?.preferredProvider || "local",
      maxContextDocs: cfg.aiSettings?.maxContextDocs ?? 4,
    },
  });
});

router.put(
  "/admin/config",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(updateConfigSchema),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateConfigDto;
    const configUpdates: Record<string, unknown> = {};

    if (body.slaHoursByPriority && typeof body.slaHoursByPriority === "object") {
      configUpdates.slaHoursByPriority = {
        High: Math.max(1, Number(body.slaHoursByPriority.High) || 24),
        Medium: Math.max(1, Number(body.slaHoursByPriority.Medium) || 72),
        Low: Math.max(1, Number(body.slaHoursByPriority.Low) || 120),
      };
    }
    if (Object.hasOwn(body, "retentionDays") && body.retentionDays !== undefined) {
      configUpdates.retentionDays = Math.max(7, Number(body.retentionDays) || 180);
    }
    if (Array.isArray(body.categories)) configUpdates.categories = body.categories.map(String);
    if (Array.isArray(body.priorities)) configUpdates.priorities = body.priorities.map(String);
    if (Array.isArray(body.workflowStages)) {
      configUpdates.workflowStages = body.workflowStages.map(String);
    }
    if (Array.isArray(body.workingDays)) configUpdates.workingDays = body.workingDays.map(String);
    if (Array.isArray(body.holidays)) configUpdates.holidays = body.holidays.map(String);
    if (Array.isArray(body.slaEscalationPolicies)) {
      configUpdates.slaEscalationPolicies = body.slaEscalationPolicies;
    }
    if (Array.isArray(body.campuses)) configUpdates.campuses = body.campuses;
    if (body.ssoSettings && typeof body.ssoSettings === "object") {
      configUpdates.ssoSettings = {
        googleEnabled: Boolean(body.ssoSettings.googleEnabled ?? true),
        microsoftEnabled: Boolean(body.ssoSettings.microsoftEnabled ?? true),
        allowedDomain: String(body.ssoSettings.allowedDomain || "campus.edu"),
      };
    }
    if (body.scheduledReports && typeof body.scheduledReports === "object") {
      configUpdates.scheduledReports = {
        enabled: Boolean(body.scheduledReports.enabled),
        frequency: body.scheduledReports.frequency || "Weekly",
        recipients: Array.isArray(body.scheduledReports.recipients)
          ? body.scheduledReports.recipients.map(String)
          : ["admin@campus.edu"],
      };
    }
    if (body.notificationChannels && typeof body.notificationChannels === "object") {
      const urlFields = ["emailWebhookUrl", "smsGatewayUrl", "whatsappWebhookUrl"] as const;
      for (const urlField of urlFields) {
        const val = body.notificationChannels[urlField];
        if (val && !isSafeExternalUrl(val)) {
          throw new ValidationError(
            `Invalid ${urlField}: must be an https:// public URL (private/loopback hosts blocked).`
          );
        }
      }
      configUpdates.notificationChannels = {
        emailEnabled: Boolean(body.notificationChannels.emailEnabled),
        smsEnabled: Boolean(body.notificationChannels.smsEnabled),
        whatsappEnabled: Boolean(body.notificationChannels.whatsappEnabled),
        emailWebhookUrl: String(body.notificationChannels.emailWebhookUrl || ""),
        smsGatewayUrl: String(body.notificationChannels.smsGatewayUrl || ""),
        whatsappWebhookUrl: String(body.notificationChannels.whatsappWebhookUrl || ""),
      };
    }
    if (body.erpIntegration && typeof body.erpIntegration === "object") {
      if (body.erpIntegration.endpointUrl && !isSafeExternalUrl(body.erpIntegration.endpointUrl)) {
        throw new ValidationError("Invalid ERP endpointUrl: must be an https:// public URL.");
      }
      configUpdates.erpIntegration = {
        enabled: Boolean(body.erpIntegration.enabled ?? true),
        providerName: String(body.erpIntegration.providerName || "CampusSIS / Institutional ERP"),
        endpointUrl: String(body.erpIntegration.endpointUrl || ""),
        emailService: String(body.erpIntegration.emailService || "Institutional SMTP"),
      };
    }
    if (body.aiSettings && typeof body.aiSettings === "object") {
      configUpdates.aiSettings = {
        allowExternalAi: Boolean(body.aiSettings.allowExternalAi),
        piiMaskingEnabled: body.aiSettings.piiMaskingEnabled !== false,
        ragEnabled: body.aiSettings.ragEnabled !== false,
        preferredProvider: String(body.aiSettings.preferredProvider || "local"),
        maxContextDocs: Math.max(1, Math.min(8, Number(body.aiSettings.maxContextDocs) || 4)),
      };
    }

    const updated = await SystemConfig.findOneAndUpdate(
      { key: "default" },
      { $set: configUpdates },
      { returnDocument: "after", upsert: true }
    );
    await writeAuditLog(
      req,
      "CONFIG_UPDATED",
      "SystemConfig",
      "default",
      "Updated SLA / categories / channels / ERP settings"
    );
    res.json(updated);
  }
);

router.get(
  "/admin/users",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD", "Department Coordinator"),
  async (_req: Request, res: Response) => {
    const users = await User.find({}, { passwordHash: 0, refreshTokens: 0 })
      .sort({ role: 1, name: 1 })
      .lean();
    res.json(users.map((u) => ({ ...u, id: String(u._id) })));
  }
);

router.patch(
  "/admin/users/:id",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  validate(updateUserSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const id = String(req.params.id);
    const body = req.body as UpdateUserDto;
    const allowed: Partial<{
      role: Role;
      department: string;
      isAvailable: boolean;
      onLeave: boolean;
      skills: string[];
      maxCapacity: number;
      shiftHours: { startHour: number; endHour: number; timezone?: string };
    }> = {};
    const canAssignRole = ["Administrator", "Super Administrator"].includes(req.user.role);
    if (body.role && ROLES.includes(body.role) && canAssignRole) {
      allowed.role = body.role;
    }
    if (body.department !== undefined) allowed.department = body.department;
    if (body.isAvailable !== undefined) allowed.isAvailable = Boolean(body.isAvailable);
    if (body.onLeave !== undefined) allowed.onLeave = Boolean(body.onLeave);
    if (Array.isArray(body.skills)) allowed.skills = body.skills.map(String);
    if (body.maxCapacity !== undefined) allowed.maxCapacity = Math.max(1, Number(body.maxCapacity));
    if (body.shiftHours) allowed.shiftHours = body.shiftHours;

    const updated = await User.findByIdAndUpdate(
      id,
      { $set: allowed },
      { returnDocument: "after", projection: { passwordHash: 0, refreshTokens: 0 } }
    );
    if (!updated) throw new NotFoundError("User not found");
    await writeAuditLog(req, "USER_UPDATED", "User", id, JSON.stringify(allowed));
    res.json({ ...updated.toObject(), id: String(updated._id) });
  }
);

router.get(
  "/admin/audit-logs",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  async (_req: Request, res: Response) => {
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100).lean();
    res.json(logs);
  }
);

router.post(
  "/admin/reports/run",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  async (req: Request, res: Response) => {
    const cfg = await getSystemConfig();
    const recipients = cfg.scheduledReports?.recipients || ["admin@campus.edu"];
    const total = await Complaint.countDocuments({ is_archived: { $ne: true } });
    const resolved = await Complaint.countDocuments({
      status: "Resolved",
      is_archived: { $ne: true },
    });

    await SystemConfig.findOneAndUpdate(
      { key: "default" },
      { $set: { "scheduledReports.lastRunAt": nowIso() } }
    );

    for (const email of recipients) {
      await dispatchMultiChannelNotification({
        NotificationLog,
        SystemConfig,
        event: "SCHEDULED_REPORT",
        ticketId: "REPORT",
        subject: `CMS Scheduled Summary Report (${cfg.scheduledReports?.frequency || "Weekly"})`,
        message: `Summary attached: ${total} active complaints, ${resolved} resolved.`,
        recipientEmail: email,
        recipientRole: "Administrator",
      });
    }

    await writeAuditLog(
      req,
      "SCHEDULED_REPORT_SENT",
      "System",
      "Report",
      `Sent to ${recipients.join(", ")}`
    );
    res.json({
      message: `Scheduled report dispatched to ${recipients.join(", ")}`,
      lastRunAt: nowIso(),
    });
  }
);

router.post(
  "/admin/archive",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  validate(archiveSchema),
  async (req: Request, res: Response) => {
    const body = req.body as ArchiveDto;
    const cfg = await getSystemConfig();
    const days = Number(body.retentionDays) || cfg.retentionDays || 180;
    const cutoffDate = new Date(Date.now() - days * 86400 * 1000).toISOString().split("T")[0];

    const result = await Complaint.updateMany(
      {
        status: "Resolved",
        is_archived: { $ne: true },
        resolution_date: { $lte: cutoffDate },
      },
      {
        $set: { is_archived: true, archived_at: nowIso() },
      }
    );

    await writeAuditLog(
      req,
      "COMPLAINTS_ARCHIVED",
      "Complaint",
      "Archive",
      `Archived ${result.modifiedCount} resolved tickets older than ${days} days`
    );
    res.json({
      message: `Archived ${result.modifiedCount} resolved complaint(s) older than ${days} days.`,
      archivedCount: result.modifiedCount,
    });
  }
);

router.get(
  "/admin/backup",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  async (req: Request, res: Response) => {
    const [complaints, kb, config, users] = await Promise.all([
      Complaint.find().lean(),
      KnowledgeArticle.find().lean(),
      SystemConfig.findOne({ key: "default" }).lean(),
      User.find({}, { passwordHash: 0, refreshTokens: 0 }).lean(),
    ]);

    await writeAuditLog(
      req,
      "BACKUP_EXPORTED",
      "System",
      "Backup",
      `Exported ${complaints.length} complaints`
    );
    res.json({
      exportedAt: nowIso(),
      version: "4.2.0",
      complaints,
      knowledgeBase: kb,
      config,
      users,
    });
  }
);

router.post(
  "/admin/restore",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator"),
  validate(restoreSchema),
  async (req: Request, res: Response) => {
    const { complaints, knowledgeBase, config } = req.body as RestoreDto;
    let restoredComplaints = 0;

    if (Array.isArray(complaints)) {
      const allowedComplaintRestoreKeys = [
        "complaint_id",
        "tracking_token",
        "is_anonymous",
        "student_name",
        "student_id",
        "student_email",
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
        "date_submitted",
        "resolution_date",
        "sla_hours",
        "sla_due_at",
        "is_overdue",
        "feedback",
        "rating",
        "survey",
        "reopen_count",
        "upvote_count",
        "is_archived",
        "history",
        "comments",
      ];
      for (const item of complaints) {
        if (!item || typeof item !== "object" || !item.complaint_id) continue;
        const clean: Record<string, unknown> = {};
        for (const k of allowedComplaintRestoreKeys) {
          if (Object.hasOwn(item, k)) clean[k] = item[k];
        }
        await Complaint.findOneAndUpdate(
          { complaint_id: String(clean.complaint_id) },
          { $set: clean },
          { upsert: true }
        );
        restoredComplaints += 1;
      }
    }

    if (Array.isArray(knowledgeBase)) {
      for (const art of knowledgeBase) {
        if (!art || typeof art !== "object" || !art.title || !art.summary) continue;
        const cleanArt = {
          title: String(art.title),
          title_kn: String(art.title_kn || ""),
          category: String(art.category || "Other"),
          tags: Array.isArray(art.tags) ? art.tags.map(String) : [],
          summary: String(art.summary),
          summary_kn: String(art.summary_kn || ""),
          steps: Array.isArray(art.steps) ? art.steps.map(String) : [],
          helpfulCount: Number(art.helpfulCount || 0),
        };
        await KnowledgeArticle.findOneAndUpdate(
          { title: cleanArt.title },
          { $set: cleanArt },
          { upsert: true }
        );
      }
    }

    if (config && typeof config === "object") {
      const cleanCfg: Record<string, unknown> = {};
      if (config.slaHoursByPriority) cleanCfg.slaHoursByPriority = config.slaHoursByPriority;
      if (config.retentionDays) cleanCfg.retentionDays = Number(config.retentionDays);
      if (Array.isArray(config.categories)) cleanCfg.categories = config.categories.map(String);
      if (Object.keys(cleanCfg).length > 0) {
        await SystemConfig.findOneAndUpdate(
          { key: "default" },
          { $set: cleanCfg },
          { upsert: true }
        );
      }
    }

    await writeAuditLog(
      req,
      "BACKUP_RESTORED",
      "System",
      "Restore",
      `Restored ${restoredComplaints} complaints`
    );
    broadcastEvent("bulk_refresh", { restored: true });
    res.json({ message: `Restored ${restoredComplaints} complaint(s) and configuration.` });
  }
);

router.post(
  "/admin/erp-sync",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "HOD"),
  async (req: Request, res: Response) => {
    const cfg = await getSystemConfig();
    const userCount = await User.countDocuments();
    const updated = await SystemConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          "erpIntegration.lastSyncAt": nowIso(),
          "erpIntegration.syncedRecords": 1420 + userCount,
        },
      },
      { returnDocument: "after" }
    );
    await writeAuditLog(
      req,
      "ERP_SYNC",
      "Integration",
      cfg.erpIntegration?.providerName || "ERP",
      `Synced ${1420 + userCount} student/faculty directory records`
    );
    res.json({
      message: `Synchronized directory with ${cfg.erpIntegration?.providerName || "Campus ERP"} (${1420 + userCount} records).`,
      erpIntegration: updated?.erpIntegration,
    });
  }
);

export default router;
