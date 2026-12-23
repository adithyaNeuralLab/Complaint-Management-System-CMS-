import crypto from "crypto";
import {
  AuditLog,
  Complaint,
  ConsentRecord,
  ErasureRequest,
  NotificationLog,
  SystemConfig,
  User,
  type ConsentPurpose,
  type IConsentRecord,
  type IErasureRequest,
} from "../../models";
import { getSystemConfig } from "../../config/db";
import { logger } from "../../utils/logger";
import { ConflictError, NotFoundError } from "../../utils/errors";
import { decryptSensitiveComplaintData } from "./fieldEncryptionService";

export const CONSENT_PURPOSES: Array<{
  purpose: ConsentPurpose;
  label: string;
  description: string;
  lawfulBasis: IConsentRecord["lawfulBasis"];
  requiredForCoreService: boolean;
}> = [
  {
    purpose: "grievance_processing",
    label: "Grievance Processing & Resolution",
    description: "Process complaint details, location, and officer assignment to resolve campus issues (DPDP Sec. 6 / GDPR Art. 6(1)(b)).",
    lawfulBasis: "legitimate_interest",
    requiredForCoreService: true,
  },
  {
    purpose: "notifications",
    label: "Multi-Channel Status Alerts",
    description: "Deliver complaint status updates via Email, SMS, WhatsApp, and Web Push.",
    lawfulBasis: "consent",
    requiredForCoreService: false,
  },
  {
    purpose: "ai_assistance",
    label: "AI Classification & Chatbot Assistance",
    description: "Use PII-masked text to classify complaints and suggest knowledge base resolutions.",
    lawfulBasis: "consent",
    requiredForCoreService: false,
  },
  {
    purpose: "analytics_anonymized",
    label: "Anonymized Campus Analytics",
    description: "Include anonymized ticket metrics in institutional SLA, NAAC/NBA/IQAC, and staffing forecasts.",
    lawfulBasis: "public_interest",
    requiredForCoreService: false,
  },
  {
    purpose: "parent_portal",
    label: "Parent / Guardian Consent Portal",
    description: "Share specific ticket progress with a parent/guardian when an explicit consent code is issued.",
    lawfulBasis: "consent",
    requiredForCoreService: false,
  },
  {
    purpose: "marketing_notices",
    label: "Campus Wellness & Survey Reminders",
    description: "Receive optional CSAT/NPS follow-up reminders and campus improvement digests.",
    lawfulBasis: "consent",
    requiredForCoreService: false,
  },
];

export async function recordUserConsent(params: {
  userId: string;
  userEmail: string;
  purpose: ConsentPurpose;
  granted: boolean;
  version?: string;
  lawfulBasis?: IConsentRecord["lawfulBasis"];
  ip?: string;
  userAgent?: string;
}) {
  const meta = CONSENT_PURPOSES.find((p) => p.purpose === params.purpose);
  const consentId = `CNS-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const created = await ConsentRecord.create({
    consentId,
    userId: params.userId,
    userEmail: params.userEmail.toLowerCase(),
    purpose: params.purpose,
    version: params.version || "2026.1",
    lawfulBasis: params.lawfulBasis || meta?.lawfulBasis || "consent",
    granted: params.granted,
    ip: params.ip || "",
    userAgent: (params.userAgent || "").slice(0, 140),
    recordedAt: new Date().toISOString(),
  });
  return created;
}

export async function getUserConsentSnapshot(userId: string) {
  const history = await ConsentRecord.find({ userId }).sort({ recordedAt: -1 }).lean();
  const latestByPurpose: Record<string, IConsentRecord> = {};
  for (const rec of history) {
    if (!latestByPurpose[rec.purpose]) {
      latestByPurpose[rec.purpose] = rec;
    }
  }
  return {
    catalog: CONSENT_PURPOSES,
    currentState: CONSENT_PURPOSES.map((item) => ({
      ...item,
      granted: latestByPurpose[item.purpose]?.granted ?? item.requiredForCoreService,
      version: latestByPurpose[item.purpose]?.version || "2026.1",
      recordedAt: latestByPurpose[item.purpose]?.recordedAt || null,
    })),
    history: history.slice(0, 50),
  };
}

export async function buildUserDataExport(userId: string) {
  const user = await User.findById(userId, {
    passwordHash: 0,
    refreshTokens: 0,
    twoFactorSecret: 0,
    twoFactorBackupCodes: 0,
  }).lean();
  if (!user) throw new NotFoundError("User account not found");

  const [complaintsRaw, consents, notifications, erasureRequests] = await Promise.all([
    Complaint.find({
      $or: [{ reporter_user_id: userId }, { student_email: user.email }],
    })
      .sort({ date_submitted: -1 })
      .lean(),
    ConsentRecord.find({ userId }).sort({ recordedAt: -1 }).lean(),
    NotificationLog.find({ recipientEmail: user.email }).sort({ createdAt: -1 }).limit(200).lean(),
    ErasureRequest.find({ userId }).sort({ requestedAt: -1 }).lean(),
  ]);

  const complaints = complaintsRaw.map((c) => decryptSensitiveComplaintData(c));

  return {
    exportFormat: "DPDP-GDPR-PORTABILITY-v1",
    exportedAt: new Date().toISOString(),
    dataController: "Campus CMS Institutional Governance",
    profile: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      campusId: user.campusId,
      studentOrStaffId: user.studentOrStaffId,
      phone: user.phone,
      whatsapp: user.whatsapp,
      twoFactorEnabled: user.twoFactorEnabled,
      passkeyCount: (user.passkeys || []).length,
      passkeys: (user.passkeys || []).map((p) => ({
        credentialId: p.credentialId,
        deviceName: p.deviceName,
        authenticatorType: p.authenticatorType,
        createdAt: p.createdAt,
        lastUsedAt: p.lastUsedAt,
      })),
      privacyPreferences: user.privacyPreferences,
      activeSessions: user.activeSessions,
    },
    consents,
    complaints,
    notifications,
    erasureRequests,
  };
}

export async function createErasureRequest(params: {
  userId: string;
  userEmail: string;
  userName: string;
  reason: string;
}) {
  const existingPending = await ErasureRequest.findOne({
    userId: params.userId,
    status: "Pending",
  }).lean();
  if (existingPending) {
    throw new ConflictError("You already have a pending Right to Erasure request");
  }

  const requestId = `ERS-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const created = await ErasureRequest.create({
    requestId,
    userId: params.userId,
    userEmail: params.userEmail,
    userName: params.userName,
    reason: params.reason,
    status: "Pending",
    requestedAt: new Date().toISOString(),
  });
  return created;
}

export async function reviewErasureRequest(params: {
  requestId: string;
  decision: "approve" | "reject";
  reviewerEmail: string;
  reviewerRole: string;
  reviewNote?: string;
}): Promise<IErasureRequest> {
  const reqDoc = await ErasureRequest.findOne({ requestId: params.requestId });
  if (!reqDoc) throw new NotFoundError(`Erasure request ${params.requestId} not found`);
  if (reqDoc.status !== "Pending") {
    throw new ConflictError(`Erasure request ${params.requestId} has already been ${reqDoc.status}`);
  }

  const now = new Date().toISOString();
  reqDoc.reviewedBy = params.reviewerEmail;
  reqDoc.reviewedAt = now;
  reqDoc.reviewNote = params.reviewNote || "";

  if (params.decision === "reject") {
    reqDoc.status = "Rejected";
    await reqDoc.save();
    await AuditLog.create({
      actorEmail: params.reviewerEmail,
      actorRole: params.reviewerRole,
      action: "PRIVACY_ERASURE_REJECTED",
      targetType: "ErasureRequest",
      targetId: reqDoc.requestId,
      details: `Rejected erasure request for ${reqDoc.userEmail}: ${reqDoc.reviewNote || "No note"}`,
    });
    return reqDoc.toObject();
  }

  // Approve -> Anonymize user & linked complaints while keeping aggregate analytics intact
  const anonSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  const anonEmail = `anonymized-${anonSuffix.toLowerCase()}@erased.invalid`;
  const anonName = `Anonymized User #${anonSuffix}`;

  const user = await User.findById(reqDoc.userId);
  if (user) {
    user.name = anonName;
    user.email = anonEmail;
    user.studentOrStaffId = "";
    user.phone = "";
    user.whatsapp = "";
    user.refreshTokens = [];
    user.activeSessions = [];
    user.passkeys = [];
    user.pushSubscriptions = [];
    user.lastLoginGeo = null;
    user.isAvailable = false;
    user.isAnonymized = true;
    user.anonymizedAt = now;
    await user.save();
  }

  const complaintUpdate = await Complaint.updateMany(
    {
      $or: [{ reporter_user_id: reqDoc.userId }, { student_email: reqDoc.userEmail }],
    },
    {
      $set: {
        student_name: anonName,
        student_id: "",
        student_email: "",
        student_phone: "",
        is_anonymous: true,
        anon_alias: anonName,
      },
    }
  );

  await NotificationLog.deleteMany({ recipientEmail: reqDoc.userEmail });

  reqDoc.status = "Completed";
  reqDoc.anonymizedRecordsCount = (complaintUpdate.modifiedCount || 0) + (user ? 1 : 0);
  await reqDoc.save();

  await AuditLog.create({
    actorEmail: params.reviewerEmail,
    actorRole: params.reviewerRole,
    action: "PRIVACY_ERASURE_COMPLETED",
    targetType: "ErasureRequest",
    targetId: reqDoc.requestId,
    details: `Anonymized user account and ${complaintUpdate.modifiedCount || 0} linked complaint(s) under DPDP/GDPR.`,
  });

  return reqDoc.toObject();
}

export interface RetentionPurgeSummary {
  executedAt: string;
  dryRun: boolean;
  retentionDaysResolved: number;
  retentionDaysNotifications: number;
  archivedOrPurgedComplaints: number;
  purgedNotifications: number;
}

export async function runDataRetentionPurge(options: {
  dryRun?: boolean;
  retentionDaysResolvedOverride?: number;
  retentionDaysNotificationsOverride?: number;
} = {}): Promise<RetentionPurgeSummary> {
  const cfg = await getSystemConfig();
  const retentionDaysResolved =
    options.retentionDaysResolvedOverride ?? cfg.privacySettings?.retentionDaysResolved ?? 365;
  const retentionDaysNotifications =
    options.retentionDaysNotificationsOverride ?? cfg.privacySettings?.retentionDaysNotifications ?? 180;
  const dryRun = Boolean(options.dryRun);

  const complaintCutoffDate = new Date(Date.now() - retentionDaysResolved * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const notifCutoffDate = new Date(Date.now() - retentionDaysNotifications * 86_400_000);

  const complaintFilter = {
    status: "Resolved",
    date_submitted: { $lte: complaintCutoffDate },
    is_archived: { $ne: true },
  };
  const notifFilter = {
    createdAt: { $lte: notifCutoffDate },
  };

  let archivedOrPurgedComplaints = 0;
  let purgedNotifications = 0;

  if (dryRun) {
    archivedOrPurgedComplaints = await Complaint.countDocuments(complaintFilter);
    purgedNotifications = await NotificationLog.countDocuments(notifFilter);
  } else {
    const cRes = await Complaint.updateMany(complaintFilter, {
      $set: {
        is_archived: true,
        archived_at: new Date().toISOString(),
        student_phone: "",
        student_email: "",
      },
    });
    const nRes = await NotificationLog.deleteMany(notifFilter);
    archivedOrPurgedComplaints = cRes.modifiedCount || 0;
    purgedNotifications = nRes.deletedCount || 0;

    await SystemConfig.updateOne(
      { key: "default" },
      { $set: { "privacySettings.lastPurgeAt": new Date().toISOString() } }
    );
  }

  return {
    executedAt: new Date().toISOString(),
    dryRun,
    retentionDaysResolved,
    retentionDaysNotifications,
    archivedOrPurgedComplaints,
    purgedNotifications,
  };
}

let retentionPurgeTimer: ReturnType<typeof setInterval> | null = null;

export function startRetentionPurgeCron(): void {
  if (
    process.env.DISABLE_RETENTION_PURGE_CRON === "true" ||
    process.env.NODE_ENV === "test" ||
    retentionPurgeTimer
  ) {
    return;
  }
  const intervalMs = Math.max(300_000, Number(process.env.RETENTION_PURGE_POLL_MS || 86_400_000));
  retentionPurgeTimer = setInterval(async () => {
    try {
      const cfg = await getSystemConfig();
      if (!cfg.privacySettings?.autoPurgeEnabled) return;
      const summary = await runDataRetentionPurge({ dryRun: false });
      logger.info({ summary }, "Scheduled DPDP/GDPR data-retention purge completed");
    } catch (err) {
      logger.error({ err }, "Scheduled data-retention purge failed");
    }
  }, intervalMs);

  if (typeof retentionPurgeTimer.unref === "function") {
    retentionPurgeTimer.unref();
  }
}

export function stopRetentionPurgeCron(): void {
  if (retentionPurgeTimer) {
    clearInterval(retentionPurgeTimer);
    retentionPurgeTimer = null;
  }
}
