import express, { type Request, type Response } from "express";
import {
  AuditLog,
  Complaint,
  NotificationDeliveryLog,
  NotificationTemplate,
  User,
  type INotificationTemplateLocale,
  type NotificationLocale,
} from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  createTemplateSchema,
  deliveryLogsQuerySchema,
  deliveryWebhookSchema,
  digestPreviewQuerySchema,
  dispatchNotificationSchema,
  dlqIdParamsSchema,
  failedJobsQuerySchema,
  previewTemplateSchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
  runDigestSchema,
  templateKeyParamsSchema,
  updatePreferencesSchema,
  updateTemplateSchema,
  type CreateTemplateDto,
  type DeliveryLogsQueryDto,
  type DeliveryWebhookDto,
  type DigestPreviewQueryDto,
  type DispatchNotificationDto,
  type FailedJobsQueryDto,
  type PreviewTemplateDto,
  type PushSubscribeDto,
  type PushUnsubscribeDto,
  type RunDigestDto,
  type UpdatePreferencesDto,
  type UpdateTemplateDto,
} from "../schemas/notificationSystemSchemas";
import { AuthError, ConflictError, ForbiddenError, NotFoundError } from "../utils/errors";
import { requireAuth, requireRoles } from "../utils/security";
import {
  buildUserDigestPreview,
  DEFAULT_NOTIFICATION_TEMPLATES,
  discardFailedJob,
  enqueueTemplatedNotification,
  ensureDefaultTemplates,
  getQueueStats,
  getVapidConfig,
  listFailedJobs,
  mergeNotificationPreferences,
  renderTemplate,
  retryAllFailedJobs,
  retryFailedJob,
  runDigestBatch,
} from "../services/notifications";

const router = express.Router();

const STAFF_ROLES = new Set([
  "Department Coordinator",
  "HOD",
  "Administrator",
  "Super Administrator",
]);

// Transparent 1x1 GIF for email open tracking
const TRACKING_PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

// ===============================
// 1. PER-USER NOTIFICATION PREFERENCES
// ===============================

router.get("/preferences", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw new AuthError();
  const user = await User.findById(req.user.sub).lean();
  if (!user) throw new NotFoundError("User not found");

  const preferences = mergeNotificationPreferences(user.notificationPreferences, undefined, user.role);
  res.json({
    preferences,
    pushSubscriptionsCount: (user.pushSubscriptions || []).length,
  });
});

router.put(
  "/preferences",
  requireDatabase,
  requireAuth,
  validate(updatePreferencesSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const user = await User.findById(req.user.sub);
    if (!user) throw new NotFoundError("User not found");

    const patch = req.body as UpdatePreferencesDto;
    const merged = mergeNotificationPreferences(user.notificationPreferences, patch, user.role);
    user.notificationPreferences = merged;
    user.markModified("notificationPreferences");
    await user.save();

    res.json({
      preferences: merged,
      pushSubscriptionsCount: (user.pushSubscriptions || []).length,
    });
  }
);

// ===============================
// 2. WEB PUSH VAPID & SUBSCRIPTIONS
// ===============================

router.get("/push/vapid-public-key", (_req: Request, res: Response) => {
  const vapid = getVapidConfig();
  res.json({
    publicKey: vapid.publicKey,
    subject: vapid.subject,
    ephemeral: vapid.ephemeral,
  });
});

router.post(
  "/push/subscribe",
  requireDatabase,
  requireAuth,
  validate(pushSubscribeSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const user = await User.findById(req.user.sub);
    if (!user) throw new NotFoundError("User not found");

    const { endpoint, keys, userAgent } = req.body as PushSubscribeDto;
    const existing = (user.pushSubscriptions || []).filter((s) => s.endpoint !== endpoint);
    existing.push({
      endpoint,
      keys,
      userAgent: userAgent || req.get("user-agent") || "",
      createdAt: new Date().toISOString(),
    });
    user.pushSubscriptions = existing.slice(-5);
    await user.save();

    res.status(201).json({
      subscribed: true,
      count: user.pushSubscriptions.length,
    });
  }
);

router.delete(
  "/push/subscribe",
  requireDatabase,
  requireAuth,
  validate(pushUnsubscribeSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const user = await User.findById(req.user.sub);
    if (!user) throw new NotFoundError("User not found");

    const { endpoint } = req.body as PushUnsubscribeDto;
    user.pushSubscriptions = (user.pushSubscriptions || []).filter((s) => s.endpoint !== endpoint);
    await user.save();

    res.json({
      subscribed: false,
      count: user.pushSubscriptions.length,
    });
  }
);

// ===============================
// 3. MULTILINGUAL TEMPLATE ENGINE (ADMIN EDITABLE + LIVE PREVIEW)
// ===============================

router.get("/templates", requireDatabase, requireAuth, async (_req: Request, res: Response) => {
  await ensureDefaultTemplates();
  const templates = await NotificationTemplate.find({}).sort({ templateKey: 1 }).lean();
  res.json({ templates });
});

router.post(
  "/templates",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(createTemplateSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const body = req.body as CreateTemplateDto;
    const exists = await NotificationTemplate.findOne({ templateKey: body.templateKey }).lean();
    if (exists) {
      throw new ConflictError(`Template '${body.templateKey}' already exists`);
    }

    const enPack = body.locales.en;
    const locales: Record<NotificationLocale, INotificationTemplateLocale> = {
      en: enPack,
      kn: body.locales.kn || enPack,
      hi: body.locales.hi || enPack,
      ta: body.locales.ta || enPack,
    };

    const created = await NotificationTemplate.create({
      templateKey: body.templateKey,
      name: body.name,
      description: body.description || "",
      eventType: body.eventType,
      variables: body.variables || [],
      enabled: body.enabled ?? true,
      locales,
      updatedBy: req.user.name,
    });

    await AuditLog.create({
      actorId: req.user.sub,
      actorEmail: req.user.email,
      actorRole: req.user.role,
      action: "NOTIFICATION_TEMPLATE_CREATED",
      targetType: "NotificationTemplate",
      targetId: created.templateKey,
      details: `Created multilingual template ${created.templateKey}`,
      ip: req.ip || "",
    }).catch(() => {});

    res.status(201).json({ template: created });
  }
);

router.put(
  "/templates/:templateKey",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(updateTemplateSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    await ensureDefaultTemplates();
    const templateKey = String(req.params.templateKey);
    const tpl = await NotificationTemplate.findOne({ templateKey });
    if (!tpl) throw new NotFoundError(`Template '${templateKey}' not found`);

    const patch = req.body as UpdateTemplateDto;
    if (patch.name !== undefined) tpl.name = patch.name;
    if (patch.description !== undefined) tpl.description = patch.description;
    if (patch.eventType !== undefined) tpl.eventType = patch.eventType;
    if (patch.variables !== undefined) tpl.variables = patch.variables;
    if (patch.enabled !== undefined) tpl.enabled = patch.enabled;
    if (patch.locales) {
      tpl.locales = {
        en: patch.locales.en || tpl.locales.en,
        kn: patch.locales.kn || tpl.locales.kn,
        hi: patch.locales.hi || tpl.locales.hi,
        ta: patch.locales.ta || tpl.locales.ta,
      };
      tpl.markModified("locales");
    }
    tpl.updatedBy = req.user.name;
    await tpl.save();

    res.json({ template: tpl });
  }
);

router.delete(
  "/templates/:templateKey",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(templateKeyParamsSchema),
  async (req: Request, res: Response) => {
    const templateKey = String(req.params.templateKey);
    const deleted = await NotificationTemplate.findOneAndDelete({ templateKey }).lean();
    if (!deleted) throw new NotFoundError(`Template '${templateKey}' not found`);
    res.json({ deleted: true, templateKey });
  }
);

router.post(
  "/templates/preview",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  validate(previewTemplateSchema),
  async (req: Request, res: Response) => {
    const { templateKey, locale, variables, draftLocale } = req.body as PreviewTemplateDto;

    if (draftLocale) {
      const rendered = renderTemplate(
        {
          templateKey: templateKey || "draft_preview",
          locales: {
            en: draftLocale,
            kn: draftLocale,
            hi: draftLocale,
            ta: draftLocale,
          },
        },
        locale,
        variables
      );
      res.json({ preview: rendered });
      return;
    }

    await ensureDefaultTemplates();
    const key = templateKey || "complaint_created";
    const dbTpl = await NotificationTemplate.findOne({ templateKey: key }).lean();
    const tpl = dbTpl || DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.templateKey === key);
    if (!tpl) throw new NotFoundError(`Template '${key}' not found`);

    const rendered = renderTemplate(tpl, locale, variables);
    res.json({ preview: rendered });
  }
);

// ===============================
// 4. DELIVERY TRACKING (PIXEL + WEBHOOK + DELIVERY LOGS)
// ===============================

router.get("/track/open/:deliveryId", async (req: Request, res: Response) => {
  const deliveryId = String(req.params.deliveryId || "").trim();
  if (deliveryId) {
    await NotificationDeliveryLog.findOneAndUpdate(
      { deliveryId },
      {
        $set: {
          status: "opened",
          openedAt: new Date(),
        },
      }
    ).catch(() => {});
  }

  res.setHeader("Content-Type", "image/gif");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.status(200).send(TRACKING_PIXEL_GIF);
});

router.post(
  "/webhooks/delivery",
  requireDatabase,
  validate(deliveryWebhookSchema),
  async (req: Request, res: Response) => {
    const configuredSecret = (process.env.NOTIFICATION_WEBHOOK_SECRET || "").trim();
    if (configuredSecret) {
      const provided = req.get("x-notification-webhook-secret") || "";
      if (provided !== configuredSecret) {
        throw new ForbiddenError("Invalid delivery webhook secret");
      }
    }

    const body = req.body as DeliveryWebhookDto;
    const rawStatus = String(body.status || body.MessageStatus || "").toLowerCase();
    const statusMap: Record<string, "sent" | "delivered" | "failed" | "opened"> = {
      sent: "sent",
      queued: "sent",
      delivered: "delivered",
      read: "opened",
      opened: "opened",
      failed: "failed",
      undelivered: "failed",
      bounced: "failed",
    };
    const normalized = statusMap[rawStatus] || "delivered";

    const query: Record<string, unknown> = {};
    if (body.deliveryId) query.deliveryId = body.deliveryId;
    else if (body.providerMessageId || body.MessageSid) {
      query.providerMessageId = body.providerMessageId || body.MessageSid;
    } else {
      throw new NotFoundError("Either deliveryId or providerMessageId is required");
    }

    const now = new Date();
    const update: Record<string, unknown> = { status: normalized };
    if (normalized === "delivered") update.deliveredAt = now;
    if (normalized === "opened") update.openedAt = now;
    if (normalized === "failed") {
      update.failedAt = now;
      if (body.error) update.lastError = body.error;
    }

    const updated = await NotificationDeliveryLog.findOneAndUpdate(
      query,
      { $set: update },
      { returnDocument: "after" }
    ).lean();

    if (!updated) throw new NotFoundError("Delivery log entry not found");
    res.json({ ok: true, delivery: updated });
  }
);

router.get(
  "/delivery-logs",
  requireDatabase,
  requireAuth,
  validate(deliveryLogsQuerySchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const { channel, status, eventType, q, limit = 80 } = req.query as DeliveryLogsQueryDto;
    const isStaff = STAFF_ROLES.has(req.user.role);

    const filter: Record<string, unknown> = {};
    if (!isStaff) {
      filter.recipientEmail = req.user.email.toLowerCase();
    }
    if (channel && channel !== "All") filter.channel = channel;
    if (status && status !== "All") filter.status = status;
    if (eventType && eventType !== "All") filter.eventType = eventType;
    if (q && q.trim()) {
      const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { deliveryId: regex },
        { recipientEmail: regex },
        { ticketId: regex },
        { subject: regex },
        { provider: regex },
      ];
    }

    const logs = await NotificationDeliveryLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    const summary = {
      total: logs.length,
      queued: logs.filter((l) => l.status === "queued").length,
      sent: logs.filter((l) => l.status === "sent").length,
      delivered: logs.filter((l) => l.status === "delivered").length,
      opened: logs.filter((l) => l.status === "opened").length,
      failed: logs.filter((l) => l.status === "failed").length,
      suppressed: logs.filter((l) => l.status === "suppressed").length,
      openRatePct: 0,
    };
    const emailTotal = logs.filter(
      (l) => l.channel === "Email" && ["sent", "delivered", "opened"].includes(l.status)
    ).length;
    if (emailTotal > 0) {
      summary.openRatePct = Math.round((summary.opened / emailTotal) * 100);
    }

    res.json({ logs, summary });
  }
);

// ===============================
// 5. QUEUE STATS & ADMIN FAILED JOBS (DLQ)
// ===============================

router.get(
  "/queue/stats",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const stats = await getQueueStats();
    res.json(stats);
  }
);

router.get(
  "/failed-jobs",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(failedJobsQuerySchema),
  async (req: Request, res: Response) => {
    const { status = "failed" } = req.query as FailedJobsQueryDto;
    const jobs = await listFailedJobs(status);
    res.json({ jobs, total: jobs.length });
  }
);

router.post(
  "/failed-jobs/retry-all",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const summary = await retryAllFailedJobs(req.user.email);
    res.json(summary);
  }
);

router.post(
  "/failed-jobs/:dlqId/retry",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(dlqIdParamsSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const dlqId = String(req.params.dlqId);
    const result = await retryFailedJob(dlqId, req.user.email, { awaitCompletion: true });
    if (!result) throw new NotFoundError(`Failed job '${dlqId}' not found`);
    res.json(result);
  }
);

router.delete(
  "/failed-jobs/:dlqId",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(dlqIdParamsSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const dlqId = String(req.params.dlqId);
    const discarded = await discardFailedJob(dlqId, req.user.email);
    if (!discarded) throw new NotFoundError(`Failed job '${dlqId}' not found`);
    res.json({ discarded: true, job: discarded });
  }
);

// ===============================
// 6. DAILY / WEEKLY DIGESTS & TEMPLATED DISPATCH
// ===============================

router.get(
  "/digests/preview",
  requireDatabase,
  requireAuth,
  validate(digestPreviewQuerySchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const user = await User.findById(req.user.sub).lean();
    if (!user) throw new NotFoundError("User not found");

    const { frequency = "daily" } = req.query as DigestPreviewQueryDto;
    const complaints = await Complaint.find({ is_archived: { $ne: true } }).lean();
    const digest = await buildUserDigestPreview(user, complaints, frequency);
    res.json({ digest });
  }
);

router.post(
  "/digests/run",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate(runDigestSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const { frequency, dryRun = false, includeAllUsers = false } = req.body as RunDigestDto;
    const publicBaseUrl = `${req.protocol}://${req.get("host")}`;
    const result = await runDigestBatch(frequency, {
      dryRun,
      includeAllUsers,
      triggeredBy: req.user.email,
      publicBaseUrl,
      awaitCompletion: true,
    });
    res.json(result);
  }
);

router.post(
  "/dispatch",
  requireDatabase,
  requireAuth,
  requireRoles("Department Coordinator", "HOD", "Administrator", "Super Administrator"),
  validate(dispatchNotificationSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const body = req.body as DispatchNotificationDto;
    const publicBaseUrl = `${req.protocol}://${req.get("host")}`;
    const result = await enqueueTemplatedNotification({
      eventType: body.eventType,
      templateKey: body.templateKey || body.eventType,
      ticketId: body.ticketId || "SYSTEM",
      recipientEmail: body.recipientEmail || req.user.email,
      recipientPhone: body.recipientPhone,
      recipientName: body.recipientName,
      language: body.language,
      channels: body.channels,
      variables: body.variables,
      fallbackSubject: body.fallbackSubject,
      fallbackMessage: body.fallbackMessage,
      publicBaseUrl,
      queueOptions: { awaitCompletion: body.awaitCompletion ?? true },
    });
    res.status(202).json(result);
  }
);

export default router;
