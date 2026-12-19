import crypto from "crypto";
import {
  NotificationDeliveryLog,
  NotificationTemplate,
  SystemConfig,
  User,
  type NotificationLocale,
} from "../../models";
import { logger } from "../../utils/logger";
import { mergeNotificationPreferences, shouldSendChannel } from "./preferences";
import { enqueueNotificationJob, getNotificationQueueMode, type EnqueueJobOptions } from "./queue";
import { DEFAULT_NOTIFICATION_TEMPLATES, renderTemplate } from "./templateEngine";
import type { NotificationJobPayload, OutboundChannel } from "./types";

export interface DispatchTemplatedParams {
  eventType: string;
  templateKey?: string;
  ticketId?: string;
  recipientUserId?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  recipientName?: string;
  recipientRole?: string;
  language?: NotificationLocale;
  channels?: OutboundChannel[];
  variables?: Record<string, unknown>;
  fallbackSubject?: string;
  fallbackMessage?: string;
  publicBaseUrl?: string;
  now?: Date;
  queueOptions?: EnqueueJobOptions;
}

export interface DispatchTemplatedResult {
  queued: Array<{ deliveryId: string; jobId: string; channel: OutboundChannel; status: string }>;
  suppressed: Array<{ deliveryId: string; channel: OutboundChannel; reason: string }>;
  language: NotificationLocale;
  templateKey: string;
}

export async function enqueueTemplatedNotification(
  params: DispatchTemplatedParams
): Promise<DispatchTemplatedResult> {
  const {
    eventType,
    templateKey = eventType,
    ticketId = "SYSTEM",
    recipientUserId,
    variables = {},
    fallbackSubject = `Campus CMS Notification (${ticketId})`,
    fallbackMessage = "",
    publicBaseUrl = process.env.NOTIFICATION_PUBLIC_BASE_URL || "http://localhost:5000",
    now = new Date(),
    queueOptions,
  } = params;

  // Lookup recipient profile to honor language, quiet hours, channel toggles & push subscriptions
  let userDoc = null;
  if (recipientUserId) {
    userDoc = await User.findById(recipientUserId).lean().catch(() => null);
  } else if (params.recipientEmail) {
    userDoc = await User.findOne({ email: params.recipientEmail.toLowerCase() }).lean().catch(() => null);
  }

  const recipientRole = params.recipientRole || userDoc?.role || "Student";
  const recipientEmail = params.recipientEmail || userDoc?.email || "";
  const recipientPhone = params.recipientPhone || userDoc?.whatsapp || userDoc?.phone || "";
  const recipientName = params.recipientName || userDoc?.name || recipientEmail || "Campus Member";
  const prefs = mergeNotificationPreferences(userDoc?.notificationPreferences, undefined, recipientRole);
  const language: NotificationLocale = params.language || prefs.language || "en";

  // Check global system channel toggles
  const sysCfg = (await SystemConfig.findOne({ key: "default" }).lean().catch(() => null)) as {
    notificationChannels?: { emailEnabled?: boolean; smsEnabled?: boolean; whatsappEnabled?: boolean };
  } | null;
  const sysChannels = sysCfg?.notificationChannels || {
    emailEnabled: true,
    smsEnabled: true,
    whatsappEnabled: true,
  };

  const requestedChannels: OutboundChannel[] = params.channels || [
    "In-App",
    ...(sysChannels.emailEnabled !== false ? (["Email"] as OutboundChannel[]) : []),
    ...(sysChannels.smsEnabled !== false ? (["SMS"] as OutboundChannel[]) : []),
    ...(sysChannels.whatsappEnabled !== false ? (["WhatsApp"] as OutboundChannel[]) : []),
    "WebPush",
  ];

  // Load DB template or fallback to default template
  const dbTemplate = await NotificationTemplate.findOne({ templateKey, enabled: true })
    .lean()
    .catch(() => null);
  const fallbackTemplate = DEFAULT_NOTIFICATION_TEMPLATES.find((t) => t.templateKey === templateKey);
  const effectiveTemplate = dbTemplate || fallbackTemplate;

  const mergedVars: Record<string, unknown> = {
    recipientName,
    ticketId,
    actionUrl: `${publicBaseUrl.replace(/\/$/, "")}/?ticket=${encodeURIComponent(ticketId)}`,
    ...variables,
  };

  const queued: DispatchTemplatedResult["queued"] = [];
  const suppressed: DispatchTemplatedResult["suppressed"] = [];

  for (const channel of requestedChannels) {
    const deliveryId = `DLV-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
    const decision = shouldSendChannel(prefs, eventType, channel, now);

    const trackingPixelUrl =
      channel === "Email"
        ? `${publicBaseUrl.replace(/\/$/, "")}/api/notifications/track/open/${deliveryId}`
        : undefined;

    const rendered = effectiveTemplate
      ? renderTemplate(effectiveTemplate, language, mergedVars, trackingPixelUrl)
      : {
          templateKey,
          locale: language,
          subject: fallbackSubject,
          htmlBody: `<p>${fallbackMessage}</p>`,
          textBody: fallbackMessage,
          smsBody: fallbackMessage.slice(0, 160),
          pushTitle: fallbackSubject,
          pushBody: fallbackMessage.slice(0, 140),
          missingVariables: [],
        };

    if (!decision.allow) {
      await NotificationDeliveryLog.create({
        deliveryId,
        jobId: "",
        queueMode: getNotificationQueueMode(),
        recipientId: userDoc?._id ? String(userDoc._id) : "",
        recipientEmail,
        recipientPhone,
        recipientRole,
        channel,
        eventType,
        templateKey,
        language,
        ticketId,
        provider: "preference-guard",
        status: "suppressed",
        attempts: 0,
        maxAttempts: 0,
        lastError: decision.reason || "Suppressed by user preferences",
        subject: rendered.subject,
        preview: rendered.textBody.slice(0, 220),
      }).catch((err) => logger.warn({ err, deliveryId }, "Failed saving suppressed delivery log"));

      suppressed.push({
        deliveryId,
        channel,
        reason: decision.reason || "Suppressed by user preferences",
      });
      continue;
    }

    await NotificationDeliveryLog.create({
      deliveryId,
      jobId: "",
      queueMode: getNotificationQueueMode(),
      recipientId: userDoc?._id ? String(userDoc._id) : "",
      recipientEmail,
      recipientPhone,
      recipientRole,
      channel,
      eventType,
      templateKey,
      language,
      ticketId,
      provider: "pending",
      status: "queued",
      attempts: 0,
      maxAttempts: queueOptions?.maxAttempts ?? 3,
      subject: rendered.subject,
      preview: rendered.textBody.slice(0, 220),
    });

    const jobPayload: NotificationJobPayload = {
      deliveryId,
      channel,
      eventType,
      templateKey,
      language,
      ticketId,
      recipientId: userDoc?._id ? String(userDoc._id) : undefined,
      recipientName,
      recipientEmail,
      recipientPhone,
      recipientRole,
      subject: rendered.subject,
      htmlBody: rendered.htmlBody,
      textBody: rendered.textBody,
      smsBody: rendered.smsBody,
      pushTitle: rendered.pushTitle,
      pushBody: rendered.pushBody,
      pushSubscriptions: userDoc?.pushSubscriptions || [],
      trackingPixelUrl,
    };

    const enqueued = await enqueueNotificationJob(jobPayload, queueOptions);
    queued.push({
      deliveryId,
      jobId: enqueued.jobId,
      channel,
      status: enqueued.ok === false ? "failed" : enqueued.ok === true ? "sent" : "queued",
    });
  }

  return { queued, suppressed, language, templateKey };
}
