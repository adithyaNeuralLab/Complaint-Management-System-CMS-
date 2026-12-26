import { z } from "zod";

export const chatChannelParamSchema = z.object({
  channel: z.enum(["telegram", "slack", "teams", "whatsapp"]),
});

export const chatBotTestMessageSchema = z.object({
  channel: z.enum(["telegram", "slack", "teams", "whatsapp"]),
  externalUserId: z.string().trim().min(1).max(120).optional(),
  externalChatId: z.string().trim().min(1).max(120).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  linkedUserEmail: z.string().trim().email().optional().or(z.literal("")),
  text: z.string().trim().min(1).max(2000),
});

export const calendarConnectSchema = z.object({
  provider: z.enum(["google", "outlook"]),
  authCode: z.string().trim().min(3).max(500).optional(),
  externalCalendarId: z.string().trim().min(1).max(200).optional(),
  syncAppointments: z.boolean().optional(),
  syncSlaDeadlines: z.boolean().optional(),
});

export const calendarSyncRunSchema = z.object({
  provider: z.enum(["google", "outlook"]).optional(),
});

export const icsTokenParamSchema = z.object({
  token: z.string().trim().min(12).max(128),
});

export const createErpConnectorSchema = z.object({
  connectorId: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  provider: z.enum(["moodle", "rest", "csv", "scim"]),
  baseUrl: z.string().trim().max(500).optional().default(""),
  authType: z.enum(["bearer", "api_key", "basic", "none"]).optional().default("bearer"),
  credential: z.string().trim().max(500).optional().default(""),
  scheduleCron: z.string().trim().min(5).max(60).optional().default("0 */6 * * *"),
  scheduleIntervalMinutes: z.number().int().min(5).max(10080).optional().default(360),
  enabled: z.boolean().optional().default(true),
  syncEntities: z
    .array(z.enum(["students", "faculty", "departments", "enrollments"]))
    .min(1)
    .optional(),
});

export const runErpSyncSchema = z.object({
  csvContent: z.string().max(500_000).optional(),
  users: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(100),
        name: z.string().trim().min(1).max(150),
        email: z.string().trim().email(),
        role: z.string().trim().min(1).max(60).optional(),
        department: z.string().trim().min(1).max(120).optional(),
        phone: z.string().trim().max(40).optional(),
      })
    )
    .optional(),
  enrollments: z
    .array(
      z.object({
        courseCode: z.string().trim().min(2).max(40),
        courseName: z.string().trim().min(2).max(160),
        department: z.string().trim().max(120).optional(),
        semester: z.string().trim().max(40).optional(),
        studentEmail: z.string().trim().email(),
        studentExternalId: z.string().trim().max(80).optional(),
        facultyEmail: z.string().trim().email().optional().or(z.literal("")),
      })
    )
    .optional(),
  trigger: z.enum(["manual", "scheduled", "scim"]).optional().default("manual"),
});

export const resolveErpConflictSchema = z.object({
  resolution: z.enum(["keep_local", "accept_incoming", "merged"]),
});

export const scimCreateUserSchema = z.object({
  schemas: z.array(z.string()).optional(),
  externalId: z.string().trim().min(1).max(120).optional(),
  userName: z.string().trim().email(),
  name: z
    .object({
      formatted: z.string().trim().optional(),
      givenName: z.string().trim().optional(),
      familyName: z.string().trim().optional(),
    })
    .optional(),
  displayName: z.string().trim().max(150).optional(),
  active: z.boolean().optional().default(true),
  emails: z
    .array(z.object({ value: z.string().trim().email(), primary: z.boolean().optional() }))
    .optional(),
  roles: z.array(z.object({ value: z.string().trim() })).optional(),
  "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User": z
    .object({
      department: z.string().trim().max(120).optional(),
      employeeNumber: z.string().trim().max(80).optional(),
    })
    .optional(),
});

export const createOutboundWebhookSchema = z.object({
  name: z.string().trim().min(2).max(120),
  targetUrl: z.string().trim().url().max(500),
  events: z.array(z.string().trim().min(2).max(80)).min(1).max(30),
  enabled: z.boolean().optional().default(true),
  retryPolicy: z
    .object({
      maxAttempts: z.number().int().min(1).max(5).default(3),
      backoffMs: z.number().int().min(50).max(60_000).default(500),
    })
    .optional(),
});

export const updateOutboundWebhookSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  targetUrl: z.string().trim().url().max(500).optional(),
  events: z.array(z.string().trim().min(2).max(80)).min(1).max(30).optional(),
  enabled: z.boolean().optional(),
  retryPolicy: z
    .object({
      maxAttempts: z.number().int().min(1).max(5),
      backoffMs: z.number().int().min(50).max(60_000),
    })
    .optional(),
});

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(120),
  scopes: z
    .array(
      z.enum([
        "complaints:read",
        "complaints:write",
        "analytics:read",
        "calendar:read",
        "webhooks:manage",
        "erp:sync",
      ])
    )
    .min(1),
  rateLimitPerMin: z.number().int().min(1).max(5000).optional().default(60),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export const publicCreateComplaintSchema = z.object({
  student_name: z.string().trim().min(2).max(120),
  student_id: z.string().trim().min(2).max(60).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  priority: z.enum(["Low", "Medium", "High"]).optional(),
  description: z.string().trim().min(8).max(4000),
  location: z.string().trim().max(200).optional(),
  campus_zone: z.string().trim().max(120).optional(),
});

export const inboundEmailSchema = z.object({
  messageId: z.string().trim().max(255).optional(),
  inReplyTo: z.string().trim().max(255).optional(),
  references: z.union([z.array(z.string().trim()), z.string().trim()]).optional(),
  from: z.string().trim().min(3).max(255),
  fromName: z.string().trim().max(150).optional(),
  to: z.string().trim().max(255).optional(),
  subject: z.string().trim().min(1).max(500),
  text: z.string().max(20_000).optional(),
  html: z.string().max(40_000).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  source: z.enum(["webhook", "imap"]).optional().default("webhook"),
});

export const imapSyncSchema = z.object({
  host: z.string().trim().max(200).optional(),
  port: z.number().int().min(1).max(65535).optional().default(993),
  mailbox: z.string().trim().max(100).optional().default("INBOX"),
  messages: z.array(inboundEmailSchema).optional(),
});

export type ChatBotTestMessageDto = z.infer<typeof chatBotTestMessageSchema>;
export type CalendarConnectDto = z.infer<typeof calendarConnectSchema>;
export type CreateErpConnectorDto = z.infer<typeof createErpConnectorSchema>;
export type RunErpSyncDto = z.infer<typeof runErpSyncSchema>;
export type ResolveErpConflictDto = z.infer<typeof resolveErpConflictSchema>;
export type ScimCreateUserDto = z.infer<typeof scimCreateUserSchema>;
export type CreateOutboundWebhookDto = z.infer<typeof createOutboundWebhookSchema>;
export type UpdateOutboundWebhookDto = z.infer<typeof updateOutboundWebhookSchema>;
export type CreateApiKeyDto = z.infer<typeof createApiKeySchema>;
export type PublicCreateComplaintDto = z.infer<typeof publicCreateComplaintSchema>;
export type InboundEmailDto = z.infer<typeof inboundEmailSchema>;
export type ImapSyncDto = z.infer<typeof imapSyncSchema>;
