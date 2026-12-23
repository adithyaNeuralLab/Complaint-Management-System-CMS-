import express, { type Request, type Response } from "express";
import { AuditLog, ErasureRequest, SystemConfig } from "../models";
import { getSystemConfig, requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  createErasureRequestSchema,
  erasureRequestParamsSchema,
  recordConsentSchema,
  reviewErasureRequestSchema,
  runRetentionPurgeSchema,
  updateRetentionSettingsSchema,
  type CreateErasureRequestDto,
  type RecordConsentDto,
  type ReviewErasureRequestDto,
  type RunRetentionPurgeDto,
  type UpdateRetentionSettingsDto,
} from "../schemas/securityPrivacySchemas";
import {
  buildUserDataExport,
  createErasureRequest,
  extractClientIp,
  getUserConsentSnapshot,
  recordUserConsent,
  requirePermission,
  reviewErasureRequest,
  runDataRetentionPurge,
} from "../services/security";
import { requireAuth, requireRoles } from "../utils/security";

const router = express.Router();

// ===============================
// 1. CONSENT RECORDS (INDIA DPDP ACT / GDPR)
// ===============================

router.get("/consents", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const snapshot = await getUserConsentSnapshot(req.user!.sub);
  res.json(snapshot);
});

router.post(
  "/consents",
  requireDatabase,
  requireAuth,
  validate({ body: recordConsentSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as RecordConsentDto;
    const record = await recordUserConsent({
      userId: req.user!.sub,
      userEmail: req.user!.email,
      purpose: body.purpose,
      granted: body.granted,
      version: body.version,
      ip: extractClientIp(req),
      userAgent: String(req.headers["user-agent"] || ""),
    });

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: body.granted ? "PRIVACY_CONSENT_GRANTED" : "PRIVACY_CONSENT_WITHDRAWN",
      targetType: "ConsentRecord",
      targetId: record.consentId,
      details: `${body.granted ? "Granted" : "Withdrew"} consent for '${body.purpose}' (v${body.version})`,
      ip: extractClientIp(req),
    });

    res.status(201).json({ consent: record });
  }
);

// ===============================
// 2. DATA EXPORT (RIGHT OF ACCESS / PORTABILITY — DOWNLOAD MY DATA)
// ===============================

router.get("/export-my-data", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const archive = await buildUserDataExport(req.user!.sub);
  await AuditLog.create({
    actorId: req.user!.sub,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: "PRIVACY_DATA_EXPORTED",
    targetType: "User",
    targetId: req.user!.sub,
    details: `Exported personal data archive (${archive.complaints.length} complaints, ${archive.consents.length} consents)`,
    ip: extractClientIp(req),
  });
  res.json(archive);
});

// ===============================
// 3. RIGHT TO ERASURE / ANONYMIZATION WORKFLOW WITH ADMIN APPROVAL
// ===============================

router.post(
  "/erasure-requests",
  requireDatabase,
  requireAuth,
  validate({ body: createErasureRequestSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateErasureRequestDto;
    const created = await createErasureRequest({
      userId: req.user!.sub,
      userEmail: req.user!.email,
      userName: req.user!.name,
      reason: body.reason,
    });

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "PRIVACY_ERASURE_REQUESTED",
      targetType: "ErasureRequest",
      targetId: created.requestId,
      details: `Submitted Right to Erasure request: ${body.reason}`,
      ip: extractClientIp(req),
    });

    res.status(201).json({ request: created });
  }
);

router.get("/erasure-requests", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const isAdmin = ["Administrator", "Super Administrator"].includes(req.user!.role);
  const requests = isAdmin
    ? await ErasureRequest.find({}).sort({ requestedAt: -1 }).lean()
    : await ErasureRequest.find({ userId: req.user!.sub }).sort({ requestedAt: -1 }).lean();
  res.json({ requests });
});

router.post(
  "/erasure-requests/:requestId/review",
  requireDatabase,
  requireAuth,
  requirePermission("privacy.approve_erasure"),
  validate({ params: erasureRequestParamsSchema, body: reviewErasureRequestSchema }),
  async (req: Request, res: Response) => {
    const { requestId } = req.params as { requestId: string };
    const body = req.body as ReviewErasureRequestDto;
    const updated = await reviewErasureRequest({
      requestId,
      decision: body.decision,
      reviewerEmail: req.user!.email,
      reviewerRole: req.user!.role,
      reviewNote: body.reviewNote,
    });
    res.json({ request: updated });
  }
);

// ===============================
// 4. CONFIGURABLE DATA-RETENTION POLICIES & AUTOMATIC PURGE JOBS
// ===============================

router.get(
  "/retention",
  requireDatabase,
  requireAuth,
  requireRoles("HOD", "Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const cfg = await getSystemConfig();
    res.json({
      privacySettings: {
        retentionDaysResolved: cfg.privacySettings?.retentionDaysResolved ?? 365,
        retentionDaysAuditLogs: cfg.privacySettings?.retentionDaysAuditLogs ?? 730,
        retentionDaysNotifications: cfg.privacySettings?.retentionDaysNotifications ?? 180,
        autoPurgeEnabled: Boolean(cfg.privacySettings?.autoPurgeEnabled),
        dpoEmail: cfg.privacySettings?.dpoEmail || "dpo@campus.edu",
        lastPurgeAt: cfg.privacySettings?.lastPurgeAt || null,
      },
    });
  }
);

router.put(
  "/retention",
  requireDatabase,
  requireAuth,
  requirePermission("privacy.run_retention"),
  validate({ body: updateRetentionSettingsSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateRetentionSettingsDto;
    const cfg = await getSystemConfig();
    const merged = {
      retentionDaysResolved:
        body.retentionDaysResolved ?? cfg.privacySettings?.retentionDaysResolved ?? 365,
      retentionDaysAuditLogs:
        body.retentionDaysAuditLogs ?? cfg.privacySettings?.retentionDaysAuditLogs ?? 730,
      retentionDaysNotifications:
        body.retentionDaysNotifications ?? cfg.privacySettings?.retentionDaysNotifications ?? 180,
      autoPurgeEnabled: body.autoPurgeEnabled ?? cfg.privacySettings?.autoPurgeEnabled ?? false,
      dpoEmail: body.dpoEmail ?? cfg.privacySettings?.dpoEmail ?? "dpo@campus.edu",
      lastPurgeAt: cfg.privacySettings?.lastPurgeAt ?? null,
    };
    await SystemConfig.updateOne({ key: "default" }, { $set: { privacySettings: merged } });
    res.json({ privacySettings: merged });
  }
);

router.post(
  "/retention/run",
  requireDatabase,
  requireAuth,
  requirePermission("privacy.run_retention"),
  validate({ body: runRetentionPurgeSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as RunRetentionPurgeDto;
    const summary = await runDataRetentionPurge({
      dryRun: body.dryRun,
      retentionDaysResolvedOverride: body.retentionDaysResolvedOverride,
      retentionDaysNotificationsOverride: body.retentionDaysNotificationsOverride,
    });

    if (!body.dryRun) {
      await AuditLog.create({
        actorId: req.user!.sub,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: "PRIVACY_RETENTION_PURGE_EXECUTED",
        targetType: "System",
        targetId: "retention-policy",
        details: `Purged/archived ${summary.archivedOrPurgedComplaints} resolved complaints & ${summary.purgedNotifications} notifications`,
        ip: extractClientIp(req),
      });
    }

    res.json({ summary });
  }
);

export default router;
