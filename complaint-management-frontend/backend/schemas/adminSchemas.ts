import { z } from "zod";
import { ROLES } from "../models";
import { isSafeExternalUrl } from "../utils/security";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const safeWebhookUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((val) => isSafeExternalUrl(val), {
    message: "URL must be a public https:// endpoint (private/loopback hosts blocked).",
  })
  .optional();

export const updateConfigSchema = {
  body: z.object({
    slaHoursByPriority: z
      .object({
        High: z.coerce.number().min(1).max(720).optional(),
        Medium: z.coerce.number().min(1).max(720).optional(),
        Low: z.coerce.number().min(1).max(720).optional(),
      })
      .optional(),
    retentionDays: z.coerce.number().int().min(7).max(3650).optional(),
    categories: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
    priorities: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    workflowStages: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    workingDays: z
      .array(z.enum(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]))
      .min(1)
      .max(7)
      .optional(),
    holidays: z.array(z.string().trim().max(32)).max(100).optional(),
    slaEscalationPolicies: z
      .array(
        z.object({
          level: z.coerce.number().int().min(1).max(10),
          afterHoursOverdue: z.coerce.number().min(0).max(720),
          notifyRole: z.string().trim().min(1).max(60),
          autoEscalateStatus: z.boolean().optional(),
        })
      )
      .max(10)
      .optional(),
    campuses: z.array(z.record(z.unknown())).max(100).optional(),
    ssoSettings: z
      .object({
        googleEnabled: z.boolean().optional(),
        microsoftEnabled: z.boolean().optional(),
        allowedDomain: z.string().trim().min(1).max(120).optional(),
      })
      .optional(),
    scheduledReports: z
      .object({
        enabled: z.boolean().optional(),
        frequency: z.enum(["Daily", "Weekly", "Monthly"]).optional(),
        recipients: z.array(z.string().trim().email()).max(50).optional(),
      })
      .optional(),
    notificationChannels: z
      .object({
        emailEnabled: z.boolean().optional(),
        smsEnabled: z.boolean().optional(),
        whatsappEnabled: z.boolean().optional(),
        emailWebhookUrl: safeWebhookUrlSchema,
        smsGatewayUrl: safeWebhookUrlSchema,
        whatsappWebhookUrl: safeWebhookUrlSchema,
      })
      .optional(),
    erpIntegration: z
      .object({
        enabled: z.boolean().optional(),
        providerName: z.string().trim().max(120).optional(),
        endpointUrl: safeWebhookUrlSchema,
        emailService: z.string().trim().max(120).optional(),
      })
      .optional(),
    aiSettings: z
      .object({
        allowExternalAi: z.boolean().optional(),
        piiMaskingEnabled: z.boolean().optional(),
        ragEnabled: z.boolean().optional(),
        preferredProvider: z.enum(["local", "openai", "anthropic", "gemini", "ollama"]).optional(),
        maxContextDocs: z.coerce.number().int().min(1).max(8).optional(),
      })
      .optional(),
  }),
};

export const updateUserSchema = {
  params: z.object({
    id: z.string().trim().regex(objectIdRegex, "Invalid user ID"),
  }),
  body: z.object({
    role: z.enum(ROLES).optional(),
    department: z.string().trim().max(120).optional(),
    isAvailable: z.boolean().optional(),
    onLeave: z.boolean().optional(),
    skills: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
    maxCapacity: z.coerce.number().int().min(1).max(100).optional(),
    shiftHours: z
      .object({
        startHour: z.coerce.number().int().min(0).max(23),
        endHour: z.coerce.number().int().min(0).max(23),
        timezone: z.string().trim().max(64).optional(),
      })
      .optional(),
  }),
};

export const archiveSchema = {
  body: z.object({
    retentionDays: z.coerce.number().int().min(1).max(3650).optional(),
  }),
};

export const restoreSchema = {
  body: z.object({
    complaints: z.array(z.record(z.unknown())).max(5000).optional(),
    knowledgeBase: z.array(z.record(z.unknown())).max(1000).optional(),
    config: z.record(z.unknown()).optional(),
  }),
};

export type UpdateConfigDto = z.infer<typeof updateConfigSchema.body>;
export type UpdateUserDto = z.infer<typeof updateUserSchema.body>;
export type ArchiveDto = z.infer<typeof archiveSchema.body>;
export type RestoreDto = z.infer<typeof restoreSchema.body>;
