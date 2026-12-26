import mongoose, { type Model } from "mongoose";

// ===============================
// 1. CHAT CHANNEL BOT LINKS
// ===============================

export type ChatBotChannel = "telegram" | "slack" | "teams" | "whatsapp";

export interface IChatChannelLink {
  channel: ChatBotChannel;
  externalUserId: string;
  externalChatId: string;
  displayName: string;
  linkedUserEmail: string;
  subscribedTickets: string[];
  lastInteractionAt: string;
  messageCount: number;
}

const chatChannelLinkSchema = new mongoose.Schema<IChatChannelLink>(
  {
    channel: {
      type: String,
      enum: ["telegram", "slack", "teams", "whatsapp"],
      required: true,
      index: true,
    },
    externalUserId: { type: String, required: true, trim: true },
    externalChatId: { type: String, required: true, trim: true },
    displayName: { type: String, default: "Campus User" },
    linkedUserEmail: { type: String, default: "", lowercase: true, trim: true },
    subscribedTickets: { type: [String], default: [] },
    lastInteractionAt: { type: String, default: () => new Date().toISOString() },
    messageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);
chatChannelLinkSchema.index({ channel: 1, externalUserId: 1 }, { unique: true });

// ===============================
// 2. CALENDAR SYNC CONNECTIONS & ICS TOKENS
// ===============================

export type CalendarProvider = "google" | "outlook" | "ics";

export interface ICalendarConnection {
  userId: string;
  userEmail: string;
  provider: CalendarProvider;
  externalCalendarId: string;
  syncAppointments: boolean;
  syncSlaDeadlines: boolean;
  oauthScope: string;
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  tokenExpiresAt: string | null;
  icsFeedToken: string;
  lastSyncedAt: string | null;
  syncedEventCount: number;
  status: "connected" | "disconnected" | "error";
}

const calendarConnectionSchema = new mongoose.Schema<ICalendarConnection>(
  {
    userId: { type: String, required: true, index: true },
    userEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    provider: { type: String, enum: ["google", "outlook", "ics"], required: true },
    externalCalendarId: { type: String, default: "primary" },
    syncAppointments: { type: Boolean, default: true },
    syncSlaDeadlines: { type: Boolean, default: true },
    oauthScope: { type: String, default: "" },
    encryptedAccessToken: { type: String, default: "" },
    encryptedRefreshToken: { type: String, default: "" },
    tokenExpiresAt: { type: String, default: null },
    icsFeedToken: { type: String, default: "", index: true },
    lastSyncedAt: { type: String, default: null },
    syncedEventCount: { type: Number, default: 0 },
    status: { type: String, enum: ["connected", "disconnected", "error"], default: "connected" },
  },
  { timestamps: true }
);
calendarConnectionSchema.index({ userEmail: 1, provider: 1 }, { unique: true });

// ===============================
// 3. ERP / LMS / SCIM CONNECTORS, SYNC RUNS & ENROLLMENTS
// ===============================

export type ErpProviderType = "moodle" | "rest" | "csv" | "scim";

export interface IErpConnector {
  connectorId: string;
  name: string;
  provider: ErpProviderType;
  baseUrl: string;
  authType: "bearer" | "api_key" | "basic" | "none";
  encryptedCredential: string;
  scheduleCron: string;
  scheduleIntervalMinutes: number;
  enabled: boolean;
  syncEntities: string[];
  lastRunAt: string | null;
  lastRunStatus: "never" | "completed" | "completed_with_conflicts" | "failed";
  lastRunSummary: string;
  createdBy: string;
}

const erpConnectorSchema = new mongoose.Schema<IErpConnector>(
  {
    connectorId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    provider: { type: String, enum: ["moodle", "rest", "csv", "scim"], required: true },
    baseUrl: { type: String, default: "" },
    authType: { type: String, enum: ["bearer", "api_key", "basic", "none"], default: "bearer" },
    encryptedCredential: { type: String, default: "" },
    scheduleCron: { type: String, default: "0 */6 * * *" },
    scheduleIntervalMinutes: { type: Number, default: 360, min: 5 },
    enabled: { type: Boolean, default: true },
    syncEntities: {
      type: [String],
      default: ["students", "faculty", "departments", "enrollments"],
    },
    lastRunAt: { type: String, default: null },
    lastRunStatus: {
      type: String,
      enum: ["never", "completed", "completed_with_conflicts", "failed"],
      default: "never",
    },
    lastRunSummary: { type: String, default: "" },
    createdBy: { type: String, default: "System" },
  },
  { timestamps: true }
);

export interface IErpSyncConflict {
  conflictId: string;
  conflictType: "ROLL_ID_EMAIL_COLLISION" | "ROLE_ESCALATION_BLOCKED" | "DEPARTMENT_MISMATCH" | "INVALID_RECORD";
  externalId: string;
  email: string;
  reason: string;
  localSnapshot: Record<string, unknown>;
  incomingSnapshot: Record<string, unknown>;
  resolution: "pending" | "keep_local" | "accept_incoming" | "merged";
  resolvedBy: string;
  resolvedAt: string | null;
}

export interface IErpSyncRun {
  runId: string;
  connectorId: string;
  provider: ErpProviderType;
  trigger: "manual" | "scheduled" | "scim";
  status: "completed" | "completed_with_conflicts" | "failed";
  startedAt: string;
  completedAt: string;
  stats: {
    processed: number;
    created: number;
    updated: number;
    skipped: number;
    conflicts: number;
    departmentsSynced: number;
    enrollmentsSynced: number;
  };
  conflicts: IErpSyncConflict[];
  errorMessage: string;
}

const erpSyncRunSchema = new mongoose.Schema<IErpSyncRun>(
  {
    runId: { type: String, required: true, unique: true },
    connectorId: { type: String, required: true, index: true },
    provider: { type: String, enum: ["moodle", "rest", "csv", "scim"], required: true },
    trigger: { type: String, enum: ["manual", "scheduled", "scim"], default: "manual" },
    status: {
      type: String,
      enum: ["completed", "completed_with_conflicts", "failed"],
      default: "completed",
    },
    startedAt: { type: String, required: true },
    completedAt: { type: String, required: true },
    stats: {
      processed: { type: Number, default: 0 },
      created: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      conflicts: { type: Number, default: 0 },
      departmentsSynced: { type: Number, default: 0 },
      enrollmentsSynced: { type: Number, default: 0 },
    },
    conflicts: {
      type: [
        {
          conflictId: { type: String, required: true },
          conflictType: {
            type: String,
            enum: [
              "ROLL_ID_EMAIL_COLLISION",
              "ROLE_ESCALATION_BLOCKED",
              "DEPARTMENT_MISMATCH",
              "INVALID_RECORD",
            ],
            required: true,
          },
          externalId: { type: String, default: "" },
          email: { type: String, default: "" },
          reason: { type: String, required: true },
          localSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
          incomingSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
          resolution: {
            type: String,
            enum: ["pending", "keep_local", "accept_incoming", "merged"],
            default: "pending",
          },
          resolvedBy: { type: String, default: "" },
          resolvedAt: { type: String, default: null },
        },
      ],
      default: [],
    },
    errorMessage: { type: String, default: "" },
  },
  { timestamps: true }
);

export interface ICourseEnrollment {
  courseCode: string;
  courseName: string;
  department: string;
  semester: string;
  studentEmail: string;
  studentExternalId: string;
  facultyEmail: string;
  sourceConnectorId: string;
  syncedAt: string;
}

const courseEnrollmentSchema = new mongoose.Schema<ICourseEnrollment>(
  {
    courseCode: { type: String, required: true, trim: true, index: true },
    courseName: { type: String, required: true, trim: true },
    department: { type: String, default: "General", trim: true },
    semester: { type: String, default: "2026-Odd", trim: true },
    studentEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
    studentExternalId: { type: String, default: "" },
    facultyEmail: { type: String, default: "", lowercase: true, trim: true },
    sourceConnectorId: { type: String, default: "" },
    syncedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);
courseEnrollmentSchema.index({ courseCode: 1, studentEmail: 1, semester: 1 }, { unique: true });

// ===============================
// 4. OUTBOUND WEBHOOKS & DELIVERY LOGS
// ===============================

export interface IOutboundWebhook {
  webhookId: string;
  name: string;
  targetUrl: string;
  events: string[];
  secretHash: string;
  secretPreview: string;
  encryptedSecret: string;
  enabled: boolean;
  retryPolicy: {
    maxAttempts: number;
    backoffMs: number;
  };
  failureCount: number;
  lastDeliveredAt: string | null;
  createdBy: string;
}

const outboundWebhookSchema = new mongoose.Schema<IOutboundWebhook>(
  {
    webhookId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    targetUrl: { type: String, required: true, trim: true },
    events: { type: [String], default: [] },
    secretHash: { type: String, required: true },
    secretPreview: { type: String, required: true },
    encryptedSecret: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    retryPolicy: {
      maxAttempts: { type: Number, default: 3, min: 1, max: 5 },
      backoffMs: { type: Number, default: 500, min: 50, max: 60_000 },
    },
    failureCount: { type: Number, default: 0 },
    lastDeliveredAt: { type: String, default: null },
    createdBy: { type: String, default: "System" },
  },
  { timestamps: true }
);

export interface IWebhookDeliveryLog {
  deliveryId: string;
  webhookId: string;
  event: string;
  targetUrl: string;
  requestPayload: Record<string, unknown>;
  signature: string;
  timestamp: string;
  status: "delivered" | "failed" | "retrying" | "dead_letter";
  httpStatus: number;
  attempts: number;
  maxAttempts: number;
  responseSnippet: string;
  latencyMs: number;
  isTest: boolean;
  errorMessage: string;
  createdAtIso: string;
}

const webhookDeliveryLogSchema = new mongoose.Schema<IWebhookDeliveryLog>(
  {
    deliveryId: { type: String, required: true, unique: true },
    webhookId: { type: String, required: true, index: true },
    event: { type: String, required: true, index: true },
    targetUrl: { type: String, required: true },
    requestPayload: { type: mongoose.Schema.Types.Mixed, default: {} },
    signature: { type: String, required: true },
    timestamp: { type: String, required: true },
    status: {
      type: String,
      enum: ["delivered", "failed", "retrying", "dead_letter"],
      default: "delivered",
    },
    httpStatus: { type: Number, default: 200 },
    attempts: { type: Number, default: 1 },
    maxAttempts: { type: Number, default: 3 },
    responseSnippet: { type: String, default: "" },
    latencyMs: { type: Number, default: 0 },
    isTest: { type: Boolean, default: false },
    errorMessage: { type: String, default: "" },
    createdAtIso: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

// ===============================
// 5. PUBLIC DEVELOPER API KEYS & USAGE LOGS
// ===============================

export interface IDeveloperApiKey {
  keyId: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerRole: string;
  scopes: string[];
  rateLimitPerMin: number;
  enabled: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  totalRequests: number;
  createdAtIso: string;
}

const developerApiKeySchema = new mongoose.Schema<IDeveloperApiKey>(
  {
    keyId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true },
    keyPrefix: { type: String, required: true },
    ownerUserId: { type: String, required: true, index: true },
    ownerEmail: { type: String, required: true, lowercase: true, trim: true },
    ownerRole: { type: String, required: true },
    scopes: { type: [String], default: ["complaints:read"] },
    rateLimitPerMin: { type: Number, default: 60, min: 1, max: 5000 },
    enabled: { type: Boolean, default: true },
    expiresAt: { type: String, default: null },
    lastUsedAt: { type: String, default: null },
    totalRequests: { type: Number, default: 0 },
    createdAtIso: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

export interface IApiKeyUsageLog {
  keyId: string;
  keyPrefix: string;
  method: string;
  path: string;
  scopeUsed: string;
  statusCode: number;
  latencyMs: number;
  ip: string;
  timestampIso: string;
}

const apiKeyUsageLogSchema = new mongoose.Schema<IApiKeyUsageLog>(
  {
    keyId: { type: String, required: true, index: true },
    keyPrefix: { type: String, required: true },
    method: { type: String, required: true },
    path: { type: String, required: true },
    scopeUsed: { type: String, default: "" },
    statusCode: { type: Number, required: true },
    latencyMs: { type: Number, default: 0 },
    ip: { type: String, default: "" },
    timestampIso: { type: String, default: () => new Date().toISOString(), index: true },
  },
  { timestamps: true }
);

// ===============================
// 6. EMAIL-TO-TICKET INBOUND LOGS
// ===============================

export interface IInboundEmailMessage {
  emailId: string;
  messageId: string;
  inReplyTo: string;
  references: string[];
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  matchedComplaintId: string;
  action: "created_ticket" | "threaded_reply" | "ignored_auto_reply" | "duplicate_message";
  source: "webhook" | "imap";
  receivedAt: string;
}

const inboundEmailMessageSchema = new mongoose.Schema<IInboundEmailMessage>(
  {
    emailId: { type: String, required: true, unique: true },
    messageId: { type: String, required: true, index: true },
    inReplyTo: { type: String, default: "" },
    references: { type: [String], default: [] },
    fromEmail: { type: String, required: true, lowercase: true, trim: true },
    fromName: { type: String, default: "" },
    toEmail: { type: String, default: "support@campus.edu" },
    subject: { type: String, default: "" },
    bodyText: { type: String, default: "" },
    matchedComplaintId: { type: String, default: "", index: true },
    action: {
      type: String,
      enum: ["created_ticket", "threaded_reply", "ignored_auto_reply", "duplicate_message"],
      required: true,
    },
    source: { type: String, enum: ["webhook", "imap"], default: "webhook" },
    receivedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

export const ChatChannelLink: Model<IChatChannelLink> =
  (mongoose.models.ChatChannelLink as Model<IChatChannelLink> | undefined) ||
  mongoose.model<IChatChannelLink>("ChatChannelLink", chatChannelLinkSchema);

export const CalendarConnection: Model<ICalendarConnection> =
  (mongoose.models.CalendarConnection as Model<ICalendarConnection> | undefined) ||
  mongoose.model<ICalendarConnection>("CalendarConnection", calendarConnectionSchema);

export const ErpConnector: Model<IErpConnector> =
  (mongoose.models.ErpConnector as Model<IErpConnector> | undefined) ||
  mongoose.model<IErpConnector>("ErpConnector", erpConnectorSchema);

export const ErpSyncRun: Model<IErpSyncRun> =
  (mongoose.models.ErpSyncRun as Model<IErpSyncRun> | undefined) ||
  mongoose.model<IErpSyncRun>("ErpSyncRun", erpSyncRunSchema);

export const CourseEnrollment: Model<ICourseEnrollment> =
  (mongoose.models.CourseEnrollment as Model<ICourseEnrollment> | undefined) ||
  mongoose.model<ICourseEnrollment>("CourseEnrollment", courseEnrollmentSchema);

export const OutboundWebhook: Model<IOutboundWebhook> =
  (mongoose.models.OutboundWebhook as Model<IOutboundWebhook> | undefined) ||
  mongoose.model<IOutboundWebhook>("OutboundWebhook", outboundWebhookSchema);

export const WebhookDeliveryLog: Model<IWebhookDeliveryLog> =
  (mongoose.models.WebhookDeliveryLog as Model<IWebhookDeliveryLog> | undefined) ||
  mongoose.model<IWebhookDeliveryLog>("WebhookDeliveryLog", webhookDeliveryLogSchema);

export const DeveloperApiKey: Model<IDeveloperApiKey> =
  (mongoose.models.DeveloperApiKey as Model<IDeveloperApiKey> | undefined) ||
  mongoose.model<IDeveloperApiKey>("DeveloperApiKey", developerApiKeySchema);

export const ApiKeyUsageLog: Model<IApiKeyUsageLog> =
  (mongoose.models.ApiKeyUsageLog as Model<IApiKeyUsageLog> | undefined) ||
  mongoose.model<IApiKeyUsageLog>("ApiKeyUsageLog", apiKeyUsageLogSchema);

export const InboundEmailMessage: Model<IInboundEmailMessage> =
  (mongoose.models.InboundEmailMessage as Model<IInboundEmailMessage> | undefined) ||
  mongoose.model<IInboundEmailMessage>("InboundEmailMessage", inboundEmailMessageSchema);
