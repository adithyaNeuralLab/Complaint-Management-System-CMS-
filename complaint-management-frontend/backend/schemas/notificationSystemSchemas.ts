import { z } from "zod";
import { isSafeExternalUrl } from "../utils/security";

const localeEnum = z.enum(["en", "kn", "hi", "ta"]);
const digestModeEnum = z.enum(["instant", "daily", "weekly"]);
const channelEnum = z.enum(["In-App", "Email", "SMS", "WhatsApp", "WebPush"]);
const eventTypeEnum = z.enum([
  "complaint_created",
  "status_updated",
  "assigned",
  "comment_added",
  "sla_warning",
  "sla_escalated",
  "sos_alert",
  "digest",
]);

const hhmmRegex = /^([01]?\d|2[0-3]):[0-5]\d$/;

const eventChannelPrefSchema = z
  .object({
    inApp: z.boolean().optional(),
    email: z.boolean().optional(),
    sms: z.boolean().optional(),
    whatsapp: z.boolean().optional(),
    webPush: z.boolean().optional(),
  })
  .strict();

export const updatePreferencesSchema = {
  body: z.object({
    language: localeEnum.optional(),
    digestMode: digestModeEnum.optional(),
    quietHours: z
      .object({
        enabled: z.boolean().optional(),
        start: z.string().regex(hhmmRegex, "Start time must be HH:MM").optional(),
        end: z.string().regex(hhmmRegex, "End time must be HH:MM").optional(),
        timezone: z.string().trim().min(2).max(60).optional(),
      })
      .optional(),
    channels: z
      .object({
        complaint_created: eventChannelPrefSchema.optional(),
        status_updated: eventChannelPrefSchema.optional(),
        assigned: eventChannelPrefSchema.optional(),
        comment_added: eventChannelPrefSchema.optional(),
        sla_warning: eventChannelPrefSchema.optional(),
        sla_escalated: eventChannelPrefSchema.optional(),
        sos_alert: eventChannelPrefSchema.optional(),
        digest: eventChannelPrefSchema.optional(),
      })
      .optional(),
  }),
};

export const pushSubscribeSchema = {
  body: z.object({
    endpoint: z
      .string()
      .trim()
      .url("Push endpoint must be a valid URL")
      .refine((u) => isSafeExternalUrl(u), "Push endpoint must be a safe public HTTPS URL"),
    keys: z.object({
      p256dh: z.string().trim().min(10).max(200),
      auth: z.string().trim().min(8).max(100),
    }),
    userAgent: z.string().trim().max(300).optional(),
  }),
};

export const pushUnsubscribeSchema = {
  body: z.object({
    endpoint: z.string().trim().url(),
  }),
};

const templateLocalePackSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  htmlBody: z.string().trim().min(1).max(12_000),
  textBody: z.string().trim().min(1).max(6_000),
  smsBody: z.string().trim().min(1).max(500),
  pushTitle: z.string().trim().min(1).max(150),
  pushBody: z.string().trim().min(1).max(500),
});

export const createTemplateSchema = {
  body: z.object({
    templateKey: z
      .string()
      .trim()
      .regex(/^[a-z0-9_.-]{2,64}$/, "Template key must be lowercase alphanumeric with _ . -"),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(400).optional(),
    eventType: z.string().trim().min(2).max(60),
    variables: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
    enabled: z.boolean().optional(),
    locales: z.object({
      en: templateLocalePackSchema,
      kn: templateLocalePackSchema.optional(),
      hi: templateLocalePackSchema.optional(),
      ta: templateLocalePackSchema.optional(),
    }),
  }),
};

export const updateTemplateSchema = {
  params: z.object({
    templateKey: z.string().trim().min(2).max(64),
  }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(400).optional(),
    eventType: z.string().trim().min(2).max(60).optional(),
    variables: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
    enabled: z.boolean().optional(),
    locales: z
      .object({
        en: templateLocalePackSchema.optional(),
        kn: templateLocalePackSchema.optional(),
        hi: templateLocalePackSchema.optional(),
        ta: templateLocalePackSchema.optional(),
      })
      .optional(),
  }),
};

export const templateKeyParamsSchema = {
  params: z.object({
    templateKey: z.string().trim().min(2).max(64),
  }),
};

export const previewTemplateSchema = {
  body: z.object({
    templateKey: z.string().trim().min(2).max(64).optional(),
    locale: localeEnum.default("en"),
    variables: z.record(z.unknown()).default({}),
    draftLocale: templateLocalePackSchema.optional(),
  }),
};

export const deliveryLogsQuerySchema = {
  query: z.object({
    channel: z.enum(["All", "In-App", "Email", "SMS", "WhatsApp", "WebPush"]).optional(),
    status: z
      .enum(["All", "queued", "sent", "delivered", "failed", "opened", "suppressed"])
      .optional(),
    eventType: z.string().trim().max(60).optional(),
    q: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  }),
};

export const deliveryWebhookSchema = {
  body: z.object({
    deliveryId: z.string().trim().max(80).optional(),
    providerMessageId: z.string().trim().max(160).optional(),
    MessageSid: z.string().trim().max(160).optional(),
    MessageStatus: z.string().trim().max(60).optional(),
    status: z.string().trim().max(60).optional(),
    error: z.string().trim().max(500).optional(),
  }),
};

export const failedJobsQuerySchema = {
  query: z.object({
    status: z.enum(["all", "failed", "retrying", "replayed", "discarded"]).optional(),
  }),
};

export const dlqIdParamsSchema = {
  params: z.object({
    dlqId: z.string().trim().min(3).max(64),
  }),
};

export const digestPreviewQuerySchema = {
  query: z.object({
    frequency: z.enum(["daily", "weekly"]).optional(),
  }),
};

export const runDigestSchema = {
  body: z.object({
    frequency: z.enum(["daily", "weekly"]).default("daily"),
    dryRun: z.boolean().optional(),
    includeAllUsers: z.boolean().optional(),
  }),
};

export const dispatchNotificationSchema = {
  body: z.object({
    eventType: eventTypeEnum.or(z.string().trim().min(2).max(60)),
    templateKey: z.string().trim().min(2).max(64).optional(),
    ticketId: z.string().trim().max(40).optional(),
    recipientEmail: z.string().trim().email().optional(),
    recipientPhone: z.string().trim().max(32).optional(),
    recipientName: z.string().trim().max(120).optional(),
    language: localeEnum.optional(),
    channels: z.array(channelEnum).min(1).max(5).optional(),
    variables: z.record(z.unknown()).optional(),
    fallbackSubject: z.string().trim().max(240).optional(),
    fallbackMessage: z.string().trim().max(2000).optional(),
    awaitCompletion: z.boolean().optional(),
  }),
};

export type UpdatePreferencesDto = z.infer<typeof updatePreferencesSchema.body>;
export type PushSubscribeDto = z.infer<typeof pushSubscribeSchema.body>;
export type PushUnsubscribeDto = z.infer<typeof pushUnsubscribeSchema.body>;
export type CreateTemplateDto = z.infer<typeof createTemplateSchema.body>;
export type UpdateTemplateDto = z.infer<typeof updateTemplateSchema.body>;
export type PreviewTemplateDto = z.infer<typeof previewTemplateSchema.body>;
export type DeliveryLogsQueryDto = z.infer<typeof deliveryLogsQuerySchema.query>;
export type DeliveryWebhookDto = z.infer<typeof deliveryWebhookSchema.body>;
export type FailedJobsQueryDto = z.infer<typeof failedJobsQuerySchema.query>;
export type DigestPreviewQueryDto = z.infer<typeof digestPreviewQuerySchema.query>;
export type RunDigestDto = z.infer<typeof runDigestSchema.body>;
export type DispatchNotificationDto = z.infer<typeof dispatchNotificationSchema.body>;
