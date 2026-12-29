import crypto from "crypto";
import mongoose, { type HydratedDocument, type Model, type Types } from "mongoose";
import {
  BusRoute,
  HostelLeavePass,
  HostelRoom,
  HostelRoomChangeRequest,
  HostelVisitorLog,
  LostFoundItem,
  MessHygieneInspection,
  MessMealRating,
  MessMenuItem,
  StatutoryCase,
} from "./campusServicesModels";
import {
  FloorPlan,
  IotDevice,
  PreventiveWorkOrder,
  SensorAlertRule,
  SensorTelemetryBucket,
  SparePart,
} from "./iotAssetModels";
import {
  ApiKeyUsageLog,
  CalendarConnection,
  ChatChannelLink,
  CourseEnrollment,
  DeveloperApiKey,
  ErpConnector,
  ErpSyncRun,
  InboundEmailMessage,
  OutboundWebhook,
  WebhookDeliveryLog,
} from "./integrationsModels";
import { MobileDeviceToken, SosLiveLocationSession } from "./mobileModels";
import {
  StorageLifecycleRule,
  StorageObjectRecord,
  Tenant,
} from "./scaleTenantModels";
import { FeatureFlag } from "./releaseFlagsModel";

export * from "./campusServicesModels";
export * from "./iotAssetModels";
export * from "./integrationsModels";
export * from "./mobileModels";
export * from "./scaleTenantModels";
export * from "./releaseFlagsModel";

export const AUDIT_GENESIS_HASH = "0".repeat(64);

export function computeAuditEntryHash(entry: {
  seq: number;
  prevHash: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  ip: string;
}): string {
  const canonical = JSON.stringify([
    entry.seq,
    entry.prevHash,
    entry.actorId || "anonymous",
    entry.actorEmail || "",
    entry.actorRole || "Guest",
    entry.action,
    entry.targetType || "System",
    entry.targetId || "",
    entry.details || "",
    entry.ip || "",
  ]);
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export const ROLES = [
  "Student",
  "Parent",
  "Faculty",
  "Department Coordinator",
  "Warden",
  "Statutory Committee",
  "HOD",
  "Administrator",
  "Super Administrator",
] as const;

export type Role = (typeof ROLES)[number];

export type NotificationLocale = "en" | "kn" | "hi" | "ta";
export type DigestMode = "instant" | "daily" | "weekly";
export type NotificationEventType =
  | "complaint_created"
  | "status_updated"
  | "assigned"
  | "comment_added"
  | "sla_warning"
  | "sla_escalated"
  | "sos_alert"
  | "digest";

export interface IEventChannelPrefs {
  inApp: boolean;
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  webPush: boolean;
}

export interface IQuietHours {
  enabled: boolean;
  start: string;
  end: string;
  timezone: string;
}

export interface INotificationPreferences {
  language: NotificationLocale;
  digestMode: DigestMode;
  quietHours: IQuietHours;
  channels: Record<NotificationEventType, IEventChannelPrefs>;
}

export interface IPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
}

export interface INotificationTemplateLocale {
  subject: string;
  htmlBody: string;
  textBody: string;
  smsBody: string;
  pushTitle: string;
  pushBody: string;
}

export interface INotificationTemplate {
  templateKey: string;
  name: string;
  description: string;
  eventType: NotificationEventType | string;
  variables: string[];
  enabled: boolean;
  locales: Record<NotificationLocale, INotificationTemplateLocale>;
  updatedBy?: string;
}

export interface INotificationDeliveryLog {
  deliveryId: string;
  jobId: string;
  queueMode: "bullmq" | "in-memory";
  recipientId?: string;
  recipientEmail: string;
  recipientPhone: string;
  recipientRole: string;
  channel: "In-App" | "Email" | "SMS" | "WhatsApp" | "WebPush";
  eventType: string;
  templateKey: string;
  language: NotificationLocale;
  ticketId: string;
  provider: string;
  providerMessageId?: string;
  status: "queued" | "sent" | "delivered" | "failed" | "opened" | "suppressed";
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  subject: string;
  preview: string;
  sentAt?: Date | null;
  deliveredAt?: Date | null;
  openedAt?: Date | null;
  failedAt?: Date | null;
  metadata?: Record<string, unknown>;
}

export interface INotificationDeadLetter {
  dlqId: string;
  originalJobId: string;
  deliveryId: string;
  queueName: string;
  channel: "In-App" | "Email" | "SMS" | "WhatsApp" | "WebPush";
  eventType: string;
  recipientEmail: string;
  recipientPhone: string;
  ticketId: string;
  payload: Record<string, unknown>;
  attemptsMade: number;
  lastError: string;
  stack?: string;
  status: "failed" | "retrying" | "replayed" | "discarded";
  failedAt: Date;
  replayedAt?: Date | null;
  discardedAt?: Date | null;
  resolvedBy?: string;
}

export interface ISessionEntry {
  sessionId: string;
  device: string;
  ip: string;
  userAgent: string;
  loginAt: string;
  lastActiveAt: string;
  suspicious: boolean;
}

export interface IWebAuthnCredential {
  credentialId: string;
  publicKeyPem: string;
  algorithm: "ES256" | "RS256";
  counter: number;
  deviceName: string;
  authenticatorType: "platform" | "cross-platform";
  transports: string[];
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface ILoginGeo {
  lat: number;
  lon: number;
  city: string;
  country: string;
  ip: string;
  timestamp: string;
}

export interface IUser {
  tenantId?: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role | string;
  department: string;
  campusId: string;
  studentOrStaffId: string;
  phone: string;
  whatsapp: string;
  isAvailable: boolean;
  skills?: string[];
  shiftHours?: {
    startHour: number;
    endHour: number;
    timezone?: string;
  };
  onLeave?: boolean;
  maxCapacity?: number;
  failedLoginAttempts: number;
  lockUntil: Date | null;
  refreshTokens: string[];
  ssoProvider: "local" | "google" | "microsoft";
  twoFactorEnabled: boolean;
  twoFactorSecret: string;
  twoFactorBackupCodes: string[];
  passkeys?: IWebAuthnCredential[];
  lastLoginGeo?: ILoginGeo | null;
  isAnonymized?: boolean;
  anonymizedAt?: string | null;
  activeSessions: ISessionEntry[];
  notificationPreferences?: INotificationPreferences;
  pushSubscriptions?: IPushSubscription[];
  privacyPreferences?: {
    leaderboardOptIn: boolean;
    campusHeroOptIn: boolean;
  };
}

export interface IHistoryEntry {
  action: string;
  status: string;
  note: string;
  actor: string;
  timestamp: string;
}

export interface ICommentAttachment {
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
}

export interface ICommentReaction {
  emoji: string;
  users: Array<{ userId: string; name: string }>;
}

export interface ICommentEditHistory {
  previousMessage: string;
  editedBy: string;
  editedAt: string;
}

export interface ICommentReadReceipt {
  userId: string;
  name: string;
  readAt: string;
}

export interface IComment {
  _id?: Types.ObjectId;
  author: string;
  author_id?: string;
  author_email?: string;
  role: string;
  message: string;
  visibility?: "public" | "internal";
  mentions?: string[];
  attachments?: ICommentAttachment[];
  reactions?: ICommentReaction[];
  read_by?: ICommentReadReceipt[];
  edited_at?: string | null;
  edit_history?: ICommentEditHistory[];
  is_deleted?: boolean;
  deleted_by?: string;
  deleted_at?: string | null;
  created_at: string;
}

export type WatcherNotifyRule = "all" | "status_only" | "mentions_only";

export interface IWatcher {
  userId: string;
  email: string;
  name: string;
  role: string;
  notifyOn: WatcherNotifyRule;
  addedAt: string;
}

export interface IThreadReadReceipt {
  userId: string;
  name: string;
  role: string;
  lastReadAt: string;
  lastCommentId?: string;
}

export type AnalyticsDimension =
  | "category"
  | "department"
  | "campus_zone"
  | "status"
  | "priority"
  | "assigned_to"
  | "month";

export type AnalyticsMetric =
  | "count"
  | "avg_resolution_hours"
  | "avg_csat"
  | "sla_compliance_pct"
  | "overdue_count"
  | "reopen_count";

export type AnalyticsChartType = "bar" | "line" | "area" | "pie" | "table";

export interface ISavedAnalyticsReport {
  report_id: string;
  name: string;
  description: string;
  dimension: AnalyticsDimension;
  metric: AnalyticsMetric;
  chartType: AnalyticsChartType;
  filters: {
    category?: string;
    department?: string;
    campus_zone?: string;
    status?: string;
    priority?: string;
    isOverdue?: boolean;
    dateFrom?: string;
    dateTo?: string;
  };
  isShared: boolean;
  createdBy: string;
  createdByEmail: string;
  clonedFrom?: string;
  schedule?: {
    enabled: boolean;
    frequency: "weekly" | "monthly";
    dayOfWeek?: number;
    dayOfMonth?: number;
    hourUtc?: number;
    cronExpression?: string;
    recipients: string[];
    format: "pdf" | "excel" | "csv";
    lastRunAt?: string | null;
    nextRunAt?: string | null;
  };
}

export interface ICannedResponse {
  shortcut: string;
  title: string;
  category: string;
  visibility: "public" | "internal";
  body: string;
  createdBy: string;
  usageCount: number;
}

export interface IAttachment {
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
  uploadedAt: string;
  sha256: string;
  version: number;
  accessLevel: "public" | "internal" | "restricted";
  aiMediaTags: string[];
}

export interface ISubtask {
  _id?: Types.ObjectId;
  title: string;
  assignee: string;
  status: "Pending" | "In Progress" | "Done";
  updatedAt: string;
}

export interface IAssignmentFactor {
  factor: string;
  weight: number;
  points: number;
  detail: string;
}

export interface IAssignmentExplanation {
  score: number;
  summary: string;
  factors: IAssignmentFactor[];
  candidatesEvaluated: number;
  assignedAt: string;
}

export interface IIncidentCluster {
  cluster_id: string;
  title: string;
  category: string;
  campus_zone: string;
  master_ticket_id: string;
  member_ticket_ids: string[];
  centroid_embedding: number[];
  avg_similarity: number;
  status: "Open" | "In Progress" | "Escalated" | "Resolved";
  resolution_note: string;
  created_by: string;
}

export interface ITriageCondition {
  field:
    | "category"
    | "campus_zone"
    | "priority"
    | "status"
    | "description"
    | "location"
    | "sentiment_label"
    | "upvote_count"
    | "age_hours"
    | "is_emergency"
    | "is_confidential";
  operator: "equals" | "not_equals" | "contains" | "gte" | "lte" | "in";
  value: string | number | boolean | string[];
}

export interface ITriageRuleActions {
  assignTo?: string;
  setPriority?: "High" | "Medium" | "Low";
  setDepartment?: string;
  escalate?: boolean;
  addTag?: string;
  notifyRole?: string;
}

export interface ITriageRule {
  rule_id: string;
  name: string;
  description: string;
  enabled: boolean;
  priorityOrder: number;
  matchMode: "ALL" | "ANY";
  conditions: ITriageCondition[];
  actions: ITriageRuleActions;
  createdBy: string;
  lastTestedAt?: string;
}

export interface ISurveyQuestionConfig {
  questionId: string;
  prompt: string;
  type: "rating" | "boolean" | "text";
}

export interface ISurveyCategoryResponse {
  questionId: string;
  prompt: string;
  answer: string | number | boolean;
}

export interface IReopenHistoryEntry {
  reopenedBy: string;
  reason: string;
  reopenedAt: string;
  previousOfficer: string;
  escalatedToOfficer: string;
  escalationTier: number;
}

export interface IComplaint {
  tenantId?: string;
  complaint_id: string;
  tracking_token: string;
  reporter_user_id: string;
  reporter_role: string;
  is_anonymous: boolean;
  anon_alias: string;
  is_emergency: boolean;
  sos_type: string;
  is_confidential: boolean;
  campusId: string;
  parent_consent_enabled: boolean;
  parent_access_code?: string;
  asset_id: string;
  estimated_cost: number;
  student_name: string;
  student_id: string;
  student_email: string;
  student_phone: string;
  category: string;
  department: string;
  campus_zone: string;
  location: string;
  description: string;
  urgency: number;
  severity: number;
  impact: number;
  priority_score: number;
  priority: string;
  status: string;
  assigned_to: string;
  assigned_user_email?: string;
  cluster_id?: string;
  is_master_ticket?: boolean;
  assignment_explanation?: IAssignmentExplanation;
  dynamic_priority?: {
    score: number;
    tier: string;
    rescoredAt: string;
    breakdown: Array<{ signal: string; points: number; detail: string }>;
  };
  date_submitted: string;
  resolution_date: string | null;
  sla_hours: number;
  sla_due_at: string;
  is_overdue: boolean;
  sla_reminded: boolean;
  ai_classification?: {
    suggestedCategory: string;
    confidence: number;
    keywords: string[];
  };
  sentiment?: {
    label: string;
    score: number;
    frustrationLevel: number;
    emotionIndicators: string[];
  };
  ai_summary: string;
  ai_media_findings: string[];
  e_signature?: {
    signedBy: string;
    role: string;
    signedAt: string;
    signatureHash: string;
    statement: string;
  };
  subtasks: ISubtask[];
  attachments: IAttachment[];
  reopen_count: number;
  upvote_count: number;
  upvoted_by?: string[];
  approval?: {
    required: boolean;
    status: "None" | "Pending HOD Approval" | "Approved" | "Rejected";
    requestedBy?: string;
    reviewedBy?: string;
    targetDepartment?: string;
    note?: string;
    updatedAt?: string;
  };
  feedback: string | null;
  rating: number | null;
  survey?: {
    overall: number | null;
    speed: number | null;
    quality: number | null;
    courtesy: number | null;
    nps?: number | null;
    categoryResponses?: ISurveyCategoryResponse[];
    comment: string;
    submittedAt: string;
    reminderSentAt?: string | null;
    reminderCount?: number;
  };
  escalation_tier?: number;
  reopen_history?: IReopenHistoryEntry[];
  is_truly_anonymous?: boolean;
  anonymous_token_hash?: string;
  anonymous_contact_encrypted?: string;
  encrypted_fields?: string[];
  encryption_key_id?: string;
  is_archived: boolean;
  archived_at: string | null;
  version?: number;
  watchers?: IWatcher[];
  thread_read_receipts?: IThreadReadReceipt[];
  history: IHistoryEntry[];
  comments: IComment[];
}

export interface IKnowledgeArticle {
  tenantId?: string;
  title: string;
  title_kn: string;
  category: string;
  tags: string[];
  summary: string;
  summary_kn: string;
  steps: string[];
  helpfulCount: number;
  createdBy: string;
}

export interface INotificationLog {
  recipientRole: string;
  recipientEmail: string;
  recipientPhone: string;
  channel: "In-App" | "Email" | "SMS" | "WhatsApp" | "Push";
  event: string;
  ticketId: string;
  subject: string;
  message: string;
  status: string;
  read: boolean;
}

export interface IAuditLog {
  seq?: number;
  prevHash?: string;
  entryHash?: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  ip: string;
}

export interface IRoleDefinition {
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
  updatedBy?: string;
}

export type ConsentPurpose =
  | "grievance_processing"
  | "notifications"
  | "ai_assistance"
  | "analytics_anonymized"
  | "parent_portal"
  | "marketing_notices";

export interface IConsentRecord {
  consentId: string;
  userId: string;
  userEmail: string;
  purpose: ConsentPurpose;
  version: string;
  lawfulBasis: "consent" | "legal_obligation" | "public_interest" | "legitimate_interest";
  granted: boolean;
  ip?: string;
  userAgent?: string;
  recordedAt: string;
}

export interface IErasureRequest {
  requestId: string;
  userId: string;
  userEmail: string;
  userName: string;
  reason: string;
  status: "Pending" | "Approved" | "Rejected" | "Completed";
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string | null;
  reviewNote?: string;
  anonymizedRecordsCount?: number;
}

export interface IDepartmentSpec {
  name: string;
  category: string;
  coordinator: string;
  hod: string;
  zone: string;
}

export interface ISlaEscalationPolicy {
  level: number;
  afterHoursOverdue: number;
  notifyRole: string;
  autoEscalateStatus: boolean;
}

export interface ICampusEntry {
  campusId: string;
  name: string;
  code: string;
  city: string;
  activeStudents: number;
  status: string;
}

export interface ISystemConfig {
  key: string;
  tenantId?: string;
  categories: string[];
  priorities: string[];
  workflowStages: string[];
  departments: IDepartmentSpec[];
  slaHoursByPriority: {
    High: number;
    Medium: number;
    Low: number;
    [key: string]: number;
  };
  retentionDays: number;
  scheduledReports?: {
    enabled: boolean;
    frequency: "Daily" | "Weekly" | "Monthly";
    recipients: string[];
    lastRunAt?: string;
  };
  notificationChannels?: {
    emailEnabled: boolean;
    smsEnabled: boolean;
    whatsappEnabled: boolean;
    emailWebhookUrl?: string;
    smsGatewayUrl?: string;
    whatsappWebhookUrl?: string;
  };
  erpIntegration?: {
    enabled: boolean;
    providerName: string;
    endpointUrl: string;
    emailService: string;
    lastSyncAt?: string;
    syncedRecords?: number;
  };
  workingDays?: string[];
  holidays?: string[];
  slaEscalationPolicies?: ISlaEscalationPolicy[];
  campuses?: ICampusEntry[];
  ssoSettings?: {
    googleEnabled: boolean;
    microsoftEnabled: boolean;
    allowedDomain: string;
  };
  aiSettings?: {
    allowExternalAi: boolean;
    piiMaskingEnabled: boolean;
    ragEnabled: boolean;
    preferredProvider?: string;
    maxContextDocs?: number;
  };
  reopenWindowDays?: number;
  surveyReminderAfterHours?: number;
  surveyTemplatesByCategory?: Record<string, ISurveyQuestionConfig[]>;
  securitySettings?: {
    captchaOnPublicForms: boolean;
    turnstileSiteKey?: string;
    ipAllowList: string[];
    ipDenyList: string[];
    blockBreachedPasswords: boolean;
    impossibleTravelKmh: number;
    cspReportOnly: boolean;
  };
  privacySettings?: {
    retentionDaysResolved: number;
    retentionDaysAuditLogs: number;
    retentionDaysNotifications: number;
    autoPurgeEnabled: boolean;
    dpoEmail: string;
    lastPurgeAt?: string | null;
  };
}

export interface IVectorDocument {
  docId: string;
  sourceType: "kb" | "resolved_complaint" | "policy";
  sourceId: string;
  title: string;
  content: string;
  category: string;
  embedding: number[];
  contentHash: string;
  updatedAt?: string;
}

export interface IAppointment {
  tenantId?: string;
  ticketId: string;
  studentName: string;
  studentEmail: string;
  officerName: string;
  officerRole: string;
  department: string;
  scheduledDate: string;
  timeSlot: string;
  mode: "In-Person" | "Video Call" | "Counselling";
  status: "Scheduled" | "Completed" | "Cancelled";
  agenda: string;
  minutes: string;
  actionItems: string[];
  campusId: string;
}

export interface ICampusAsset {
  tenantId?: string;
  assetCode: string;
  name: string;
  category: string;
  department: string;
  location: string;
  zone: string;
  campusId: string;
  warrantyUntil: string;
  status: "Operational" | "Needs Service" | "Under Repair" | "Retired";
  lastMaintainedAt: string;
  nextServiceAt: string;
  repairCostTotal: number;
  purchaseDate?: string;
  purchaseCost?: number;
  usefulLifeYears?: number;
  salvageValue?: number;
  serviceIntervalDays?: number;
  depreciationMethod?: "straight_line" | "declining_balance";
  notes: string;
}

export interface IBudgetEntry {
  tenantId?: string;
  department: string;
  campusId: string;
  fiscalYear: string;
  allocatedAmount: number;
  spentAmount: number;
  ticketId: string;
  description: string;
  approvedBy: string;
  eSignatureHash: string;
}

export interface IPollOption {
  label: string;
  votes: number;
}

export interface IPollSuggestion {
  tenantId?: string;
  type: "poll" | "suggestion";
  title: string;
  description: string;
  category: string;
  campusId: string;
  options: IPollOption[];
  votedBy: string[];
  upvotes: number;
  status: "Open" | "Under Review" | "Planned" | "Implemented";
  authorName: string;
}

export type UserDocument = HydratedDocument<IUser>;
export type ComplaintDocument = HydratedDocument<IComplaint>;
export type KnowledgeArticleDocument = HydratedDocument<IKnowledgeArticle>;
export type NotificationLogDocument = HydratedDocument<INotificationLog>;
export type AuditLogDocument = HydratedDocument<IAuditLog>;
export type SystemConfigDocument = HydratedDocument<ISystemConfig>;
export type AppointmentDocument = HydratedDocument<IAppointment>;
export type CampusAssetDocument = HydratedDocument<ICampusAsset>;
export type BudgetEntryDocument = HydratedDocument<IBudgetEntry>;
export type PollSuggestionDocument = HydratedDocument<IPollSuggestion>;
export type VectorDocumentDoc = HydratedDocument<IVectorDocument>;
export type IncidentClusterDocument = HydratedDocument<IIncidentCluster>;
export type TriageRuleDocument = HydratedDocument<ITriageRule>;
export type NotificationTemplateDocument = HydratedDocument<INotificationTemplate>;
export type NotificationDeliveryLogDocument = HydratedDocument<INotificationDeliveryLog>;
export type NotificationDeadLetterDocument = HydratedDocument<INotificationDeadLetter>;
export type CannedResponseDocument = HydratedDocument<ICannedResponse>;
export type SavedAnalyticsReportDocument = HydratedDocument<ISavedAnalyticsReport>;
export type RoleDefinitionDocument = HydratedDocument<IRoleDefinition>;
export type ConsentRecordDocument = HydratedDocument<IConsentRecord>;
export type ErasureRequestDocument = HydratedDocument<IErasureRequest>;

const sessionEntrySchema = new mongoose.Schema<ISessionEntry>(
  {
    sessionId: { type: String, required: true },
    device: { type: String, default: "Web Browser" },
    ip: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    loginAt: { type: String, required: true },
    lastActiveAt: { type: String, required: true },
    suspicious: { type: Boolean, default: false },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema<IUser>(
  {
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, default: "Student", trim: true },
    department: { type: String, default: "General" },
    campusId: { type: String, default: "MAIN-BLR" },
    studentOrStaffId: { type: String, default: "" },
    phone: { type: String, default: "" },
    whatsapp: { type: String, default: "" },
    isAvailable: { type: Boolean, default: true },
    skills: { type: [String], default: [] },
    shiftHours: {
      startHour: { type: Number, default: 8 },
      endHour: { type: Number, default: 18 },
      timezone: { type: String, default: "Asia/Kolkata" },
    },
    onLeave: { type: Boolean, default: false },
    maxCapacity: { type: Number, default: 10 },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    refreshTokens: { type: [String], default: [] },
    ssoProvider: { type: String, enum: ["local", "google", "microsoft"], default: "local" },
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, default: "" },
    twoFactorBackupCodes: { type: [String], default: [] },
    passkeys: {
      type: [
        {
          credentialId: { type: String, required: true },
          publicKeyPem: { type: String, required: true },
          algorithm: { type: String, enum: ["ES256", "RS256"], default: "ES256" },
          counter: { type: Number, default: 0 },
          deviceName: { type: String, default: "Passkey" },
          authenticatorType: {
            type: String,
            enum: ["platform", "cross-platform"],
            default: "platform",
          },
          transports: { type: [String], default: ["internal"] },
          createdAt: { type: String, default: () => new Date().toISOString() },
          lastUsedAt: { type: String, default: null },
        },
      ],
      default: [],
    },
    lastLoginGeo: {
      type: {
        lat: { type: Number, required: true },
        lon: { type: Number, required: true },
        city: { type: String, default: "" },
        country: { type: String, default: "" },
        ip: { type: String, default: "" },
        timestamp: { type: String, required: true },
      },
      default: null,
    },
    isAnonymized: { type: Boolean, default: false },
    anonymizedAt: { type: String, default: null },
    activeSessions: { type: [sessionEntrySchema], default: [] },
    notificationPreferences: { type: mongoose.Schema.Types.Mixed, default: undefined },
    pushSubscriptions: {
      type: [
        {
          endpoint: { type: String, required: true },
          keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
          },
          userAgent: { type: String, default: "" },
          createdAt: { type: String, default: () => new Date().toISOString() },
        },
      ],
      default: [],
    },
    privacyPreferences: {
      leaderboardOptIn: { type: Boolean, default: true },
      campusHeroOptIn: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

const historyEntrySchema = new mongoose.Schema<IHistoryEntry>(
  {
    action: { type: String, required: true },
    status: { type: String, default: "" },
    note: { type: String, default: "" },
    actor: { type: String, default: "System" },
    timestamp: { type: String, required: true },
  },
  { _id: false }
);

const commentSchema = new mongoose.Schema<IComment>(
  {
    author: { type: String, required: true, trim: true },
    author_id: { type: String, default: "" },
    author_email: { type: String, default: "" },
    role: { type: String, default: "Staff" },
    message: { type: String, required: true, trim: true },
    visibility: { type: String, enum: ["public", "internal"], default: "public" },
    mentions: { type: [String], default: [] },
    attachments: {
      type: [
        {
          filename: { type: String, required: true },
          originalName: { type: String, required: true },
          mimeType: { type: String, required: true },
          size: { type: Number, required: true },
          url: { type: String, required: true },
        },
      ],
      default: [],
    },
    reactions: {
      type: [
        {
          emoji: { type: String, required: true },
          users: {
            type: [
              {
                userId: { type: String, required: true },
                name: { type: String, required: true },
              },
            ],
            default: [],
          },
        },
      ],
      default: [],
    },
    read_by: {
      type: [
        {
          userId: { type: String, required: true },
          name: { type: String, required: true },
          readAt: { type: String, required: true },
        },
      ],
      default: [],
    },
    edited_at: { type: String, default: null },
    edit_history: {
      type: [
        {
          previousMessage: { type: String, required: true },
          editedBy: { type: String, required: true },
          editedAt: { type: String, required: true },
        },
      ],
      default: [],
    },
    is_deleted: { type: Boolean, default: false },
    deleted_by: { type: String, default: "" },
    deleted_at: { type: String, default: null },
    created_at: { type: String, required: true },
  },
  { _id: true }
);

const attachmentSchema = new mongoose.Schema<IAttachment>(
  {
    filename: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    url: { type: String, required: true },
    uploadedAt: { type: String, required: true },
    sha256: { type: String, default: "" },
    version: { type: Number, default: 1 },
    accessLevel: {
      type: String,
      enum: ["public", "internal", "restricted"],
      default: "internal",
    },
    aiMediaTags: { type: [String], default: [] },
  },
  { _id: false }
);

const subtaskSchema = new mongoose.Schema<ISubtask>(
  {
    title: { type: String, required: true, trim: true },
    assignee: { type: String, default: "" },
    status: { type: String, enum: ["Pending", "In Progress", "Done"], default: "Pending" },
    updatedAt: { type: String, default: "" },
  },
  { _id: true }
);

const complaintSchema = new mongoose.Schema<IComplaint>(
  {
    complaint_id: { type: String, required: true, unique: true, trim: true },
    tracking_token: { type: String, default: "" },
    reporter_user_id: { type: String, default: "" },
    reporter_role: { type: String, default: "Student" },
    is_anonymous: { type: Boolean, default: false },
    anon_alias: { type: String, default: "" },
    is_emergency: { type: Boolean, default: false },
    sos_type: { type: String, default: "" },
    is_confidential: { type: Boolean, default: false },
    encrypted_fields: { type: [String], default: [] },
    encryption_key_id: { type: String, default: "" },
    campusId: { type: String, default: "MAIN-BLR" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    parent_consent_enabled: { type: Boolean, default: false },
    parent_access_code: { type: String, default: "" },
    asset_id: { type: String, default: "" },
    estimated_cost: { type: Number, default: 0 },
    student_name: { type: String, required: true, trim: true },
    student_id: { type: String, default: "", trim: true },
    student_email: { type: String, default: "", trim: true },
    student_phone: { type: String, default: "", trim: true },
    category: { type: String, required: true, trim: true },
    department: { type: String, default: "General Administration", trim: true },
    campus_zone: { type: String, default: "Main Campus", trim: true },
    location: { type: String, default: "", trim: true },
    description: { type: String, required: true, trim: true },
    urgency: { type: Number, min: 1, max: 5, default: 3 },
    severity: { type: Number, min: 1, max: 5, default: 3 },
    impact: { type: Number, min: 1, max: 5, default: 3 },
    priority_score: { type: Number, default: 27 },
    priority: { type: String, required: true, default: "Medium" },
    status: { type: String, default: "Pending" },
    assigned_to: { type: String, default: "", trim: true },
    assigned_user_email: { type: String, default: "" },
    cluster_id: { type: String, default: "", index: true },
    is_master_ticket: { type: Boolean, default: false },
    assignment_explanation: {
      score: { type: Number, default: 0 },
      summary: { type: String, default: "" },
      factors: {
        type: [
          {
            factor: String,
            weight: Number,
            points: Number,
            detail: String,
          },
        ],
        default: [],
      },
      candidatesEvaluated: { type: Number, default: 0 },
      assignedAt: { type: String, default: "" },
    },
    dynamic_priority: {
      score: { type: Number, default: 0 },
      tier: { type: String, default: "" },
      rescoredAt: { type: String, default: "" },
      breakdown: {
        type: [
          {
            signal: String,
            points: Number,
            detail: String,
          },
        ],
        default: [],
      },
    },
    date_submitted: { type: String, default: "" },
    resolution_date: { type: String, default: null },
    sla_hours: { type: Number, default: 72 },
    sla_due_at: { type: String, default: "" },
    is_overdue: { type: Boolean, default: false },
    sla_reminded: { type: Boolean, default: false },
    ai_classification: {
      suggestedCategory: { type: String, default: "" },
      confidence: { type: Number, default: 0 },
      keywords: { type: [String], default: [] },
    },
    sentiment: {
      label: { type: String, default: "Neutral" },
      score: { type: Number, default: 0 },
      frustrationLevel: { type: Number, default: 25 },
      emotionIndicators: { type: [String], default: [] },
    },
    ai_summary: { type: String, default: "" },
    ai_media_findings: { type: [String], default: [] },
    e_signature: {
      signedBy: { type: String, default: "" },
      role: { type: String, default: "" },
      signedAt: { type: String, default: "" },
      signatureHash: { type: String, default: "" },
      statement: { type: String, default: "" },
    },
    subtasks: { type: [subtaskSchema], default: [] },
    attachments: { type: [attachmentSchema], default: [] },
    reopen_count: { type: Number, default: 0 },
    upvote_count: { type: Number, default: 1 },
    upvoted_by: { type: [String], default: [] },
    approval: {
      required: { type: Boolean, default: false },
      status: {
        type: String,
        enum: ["None", "Pending HOD Approval", "Approved", "Rejected"],
        default: "None",
      },
      requestedBy: { type: String, default: "" },
      reviewedBy: { type: String, default: "" },
      targetDepartment: { type: String, default: "" },
      note: { type: String, default: "" },
      updatedAt: { type: String, default: "" },
    },
    feedback: { type: String, default: null },
    rating: { type: Number, min: 1, max: 5, default: null },
    survey: {
      overall: { type: Number, min: 1, max: 5, default: null },
      speed: { type: Number, min: 1, max: 5, default: null },
      quality: { type: Number, min: 1, max: 5, default: null },
      courtesy: { type: Number, min: 1, max: 5, default: null },
      nps: { type: Number, min: 0, max: 10, default: null },
      categoryResponses: {
        type: [
          {
            questionId: { type: String, required: true },
            prompt: { type: String, required: true },
            answer: { type: mongoose.Schema.Types.Mixed, required: true },
          },
        ],
        default: [],
      },
      comment: { type: String, default: "" },
      submittedAt: { type: String, default: "" },
      reminderSentAt: { type: String, default: null },
      reminderCount: { type: Number, default: 0 },
    },
    escalation_tier: { type: Number, default: 0 },
    reopen_history: {
      type: [
        {
          reopenedBy: { type: String, required: true },
          reason: { type: String, required: true },
          reopenedAt: { type: String, required: true },
          previousOfficer: { type: String, default: "" },
          escalatedToOfficer: { type: String, default: "" },
          escalationTier: { type: Number, default: 1 },
        },
      ],
      default: [],
    },
    is_truly_anonymous: { type: Boolean, default: false },
    anonymous_token_hash: { type: String, default: "", index: true },
    anonymous_contact_encrypted: { type: String, default: "" },
    is_archived: { type: Boolean, default: false },
    archived_at: { type: String, default: null },
    version: { type: Number, default: 1 },
    watchers: {
      type: [
        {
          userId: { type: String, required: true },
          email: { type: String, required: true },
          name: { type: String, required: true },
          role: { type: String, default: "Student" },
          notifyOn: {
            type: String,
            enum: ["all", "status_only", "mentions_only"],
            default: "all",
          },
          addedAt: { type: String, required: true },
        },
      ],
      default: [],
    },
    thread_read_receipts: {
      type: [
        {
          userId: { type: String, required: true },
          name: { type: String, required: true },
          role: { type: String, default: "Student" },
          lastReadAt: { type: String, required: true },
          lastCommentId: { type: String, default: "" },
        },
      ],
      default: [],
    },
    history: { type: [historyEntrySchema], default: [] },
    comments: { type: [commentSchema], default: [] },
  },
  { timestamps: true }
);

// Compound indexes powering analytics aggregation pipelines, heatmaps, cohorts & drill-downs
complaintSchema.index({ is_archived: 1, status: 1, date_submitted: -1 });
complaintSchema.index({ is_archived: 1, category: 1, campus_zone: 1 });
complaintSchema.index({ is_archived: 1, department: 1, status: 1 });
complaintSchema.index({ is_archived: 1, is_overdue: 1, priority: 1 });
complaintSchema.index({ is_archived: 1, escalation_tier: 1, createdAt: -1 });
// Multi-tenant cursor pagination & full-text search indexes (v4.15.0)
complaintSchema.index({ tenantId: 1, is_archived: 1, status: 1, createdAt: -1, _id: -1 });
complaintSchema.index({ tenantId: 1, category: 1, priority: 1, createdAt: -1 });
complaintSchema.index({ tenantId: 1, department: 1, sla_due_at: 1 });
complaintSchema.index({
  description: "text",
  location: "text",
  category: "text",
  student_name: "text",
});

const knowledgeArticleSchema = new mongoose.Schema<IKnowledgeArticle>(
  {
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    title: { type: String, required: true, trim: true },
    title_kn: { type: String, default: "" },
    category: { type: String, required: true },
    tags: { type: [String], default: [] },
    summary: { type: String, required: true },
    summary_kn: { type: String, default: "" },
    steps: { type: [String], default: [] },
    helpfulCount: { type: Number, default: 0 },
    createdBy: { type: String, default: "Administrator" },
  },
  { timestamps: true }
);

const notificationLogSchema = new mongoose.Schema<INotificationLog>(
  {
    recipientRole: { type: String, default: "All" },
    recipientEmail: { type: String, default: "" },
    recipientPhone: { type: String, default: "" },
    channel: {
      type: String,
      enum: ["In-App", "Email", "SMS", "WhatsApp", "Push"],
      default: "In-App",
    },
    event: { type: String, required: true },
    ticketId: { type: String, default: "" },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: { type: String, default: "Delivered" },
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const auditLogSchema = new mongoose.Schema<IAuditLog>(
  {
    seq: { type: Number, index: true },
    prevHash: { type: String, default: AUDIT_GENESIS_HASH },
    entryHash: { type: String, index: true },
    actorId: { type: String, default: "anonymous" },
    actorEmail: { type: String, default: "" },
    actorRole: { type: String, default: "Guest" },
    action: { type: String, required: true },
    targetType: { type: String, default: "System" },
    targetId: { type: String, default: "" },
    details: { type: String, default: "" },
    ip: { type: String, default: "" },
  },
  { timestamps: true }
);

auditLogSchema.pre("save", async function computeAuditChain() {
  if (!this.isNew && this.entryHash) return;
  const AuditModel = this.constructor as Model<IAuditLog>;
  const latest = await AuditModel.findOne({ seq: { $exists: true } })
    .sort({ seq: -1 })
    .select({ seq: 1, entryHash: 1 })
    .lean();
  const nextSeq = (latest?.seq || 0) + 1;
  const prevHash = latest?.entryHash || AUDIT_GENESIS_HASH;
  this.seq = nextSeq;
  this.prevHash = prevHash;
  this.entryHash = computeAuditEntryHash({
    seq: nextSeq,
    prevHash,
    actorId: this.actorId || "anonymous",
    actorEmail: this.actorEmail || "",
    actorRole: this.actorRole || "Guest",
    action: this.action,
    targetType: this.targetType || "System",
    targetId: this.targetId || "",
    details: this.details || "",
    ip: this.ip || "",
  });
});

const roleDefinitionSchema = new mongoose.Schema<IRoleDefinition>(
  {
    name: { type: String, required: true, unique: true, trim: true, index: true },
    description: { type: String, default: "" },
    isSystem: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    updatedBy: { type: String, default: "System" },
  },
  { timestamps: true }
);

const consentRecordSchema = new mongoose.Schema<IConsentRecord>(
  {
    consentId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    userEmail: { type: String, required: true, index: true },
    purpose: {
      type: String,
      enum: [
        "grievance_processing",
        "notifications",
        "ai_assistance",
        "analytics_anonymized",
        "parent_portal",
        "marketing_notices",
      ],
      required: true,
    },
    version: { type: String, default: "1.0" },
    lawfulBasis: {
      type: String,
      enum: ["consent", "legal_obligation", "public_interest", "legitimate_interest"],
      default: "consent",
    },
    granted: { type: Boolean, required: true },
    ip: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    recordedAt: { type: String, default: () => new Date().toISOString() },
  },
  { timestamps: true }
);

const erasureRequestSchema = new mongoose.Schema<IErasureRequest>(
  {
    requestId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    userEmail: { type: String, required: true },
    userName: { type: String, default: "" },
    reason: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Completed"],
      default: "Pending",
      index: true,
    },
    requestedAt: { type: String, default: () => new Date().toISOString() },
    reviewedBy: { type: String, default: "" },
    reviewedAt: { type: String, default: null },
    reviewNote: { type: String, default: "" },
    anonymizedRecordsCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const systemConfigSchema = new mongoose.Schema<ISystemConfig>(
  {
    key: { type: String, unique: true, default: "default" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    categories: { type: [String], default: [] },
    priorities: { type: [String], default: ["High", "Medium", "Low"] },
    workflowStages: {
      type: [String],
      default: ["Pending", "In Progress", "Escalated", "Resolved"],
    },
    departments: {
      type: [
        {
          name: String,
          category: String,
          coordinator: String,
          hod: String,
          zone: String,
        },
      ],
      default: [],
    },
    slaHoursByPriority: {
      High: { type: Number, default: 24 },
      Medium: { type: Number, default: 72 },
      Low: { type: Number, default: 120 },
    },
    retentionDays: { type: Number, default: 180 },
    scheduledReports: {
      enabled: { type: Boolean, default: true },
      frequency: { type: String, enum: ["Daily", "Weekly", "Monthly"], default: "Weekly" },
      recipients: { type: [String], default: ["admin@campus.edu", "hod@campus.edu"] },
      lastRunAt: { type: String, default: "" },
    },
    notificationChannels: {
      emailEnabled: { type: Boolean, default: true },
      smsEnabled: { type: Boolean, default: true },
      whatsappEnabled: { type: Boolean, default: true },
      emailWebhookUrl: { type: String, default: "" },
      smsGatewayUrl: { type: String, default: "" },
      whatsappWebhookUrl: { type: String, default: "" },
    },
    erpIntegration: {
      enabled: { type: Boolean, default: true },
      providerName: { type: String, default: "CampusSIS / Institutional ERP" },
      endpointUrl: { type: String, default: "https://erp.campus.edu/api/v1/sync" },
      emailService: { type: String, default: "Institutional SMTP / Google Workspace" },
      lastSyncAt: { type: String, default: "" },
      syncedRecords: { type: Number, default: 0 },
    },
    workingDays: {
      type: [String],
      default: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    },
    holidays: {
      type: [String],
      default: ["2026-01-26", "2026-08-15", "2026-10-02", "2026-11-01"],
    },
    slaEscalationPolicies: {
      type: [
        {
          level: Number,
          afterHoursOverdue: Number,
          notifyRole: String,
          autoEscalateStatus: Boolean,
        },
      ],
      default: [
        {
          level: 1,
          afterHoursOverdue: 0,
          notifyRole: "Department Coordinator",
          autoEscalateStatus: false,
        },
        { level: 2, afterHoursOverdue: 12, notifyRole: "HOD", autoEscalateStatus: true },
        { level: 3, afterHoursOverdue: 36, notifyRole: "Administrator", autoEscalateStatus: true },
      ],
    },
    campuses: {
      type: [
        {
          campusId: String,
          name: String,
          code: String,
          city: String,
          activeStudents: Number,
          status: String,
        },
      ],
      default: [
        {
          campusId: "MAIN-BLR",
          name: "Main Engineering Campus",
          code: "BLR-01",
          city: "Bengaluru",
          activeStudents: 4800,
          status: "Operational",
        },
        {
          campusId: "NORTH-BLR",
          name: "North Research & Hostel Campus",
          code: "BLR-02",
          city: "Bengaluru",
          activeStudents: 2150,
          status: "Operational",
        },
        {
          campusId: "MYS-EXT",
          name: "Mysuru Innovation Extension",
          code: "MYS-01",
          city: "Mysuru",
          activeStudents: 1200,
          status: "Operational",
        },
      ],
    },
    ssoSettings: {
      googleEnabled: { type: Boolean, default: true },
      microsoftEnabled: { type: Boolean, default: true },
      allowedDomain: { type: String, default: "campus.edu" },
    },
    aiSettings: {
      allowExternalAi: { type: Boolean, default: false },
      piiMaskingEnabled: { type: Boolean, default: true },
      ragEnabled: { type: Boolean, default: true },
      preferredProvider: { type: String, default: "local" },
      maxContextDocs: { type: Number, default: 4 },
    },
    reopenWindowDays: { type: Number, default: 14 },
    surveyReminderAfterHours: { type: Number, default: 24 },
    surveyTemplatesByCategory: { type: mongoose.Schema.Types.Mixed, default: undefined },
    securitySettings: {
      captchaOnPublicForms: { type: Boolean, default: false },
      turnstileSiteKey: { type: String, default: "" },
      ipAllowList: { type: [String], default: [] },
      ipDenyList: { type: [String], default: [] },
      blockBreachedPasswords: { type: Boolean, default: false },
      impossibleTravelKmh: { type: Number, default: 900 },
      cspReportOnly: { type: Boolean, default: false },
    },
    privacySettings: {
      retentionDaysResolved: { type: Number, default: 365 },
      retentionDaysAuditLogs: { type: Number, default: 730 },
      retentionDaysNotifications: { type: Number, default: 180 },
      autoPurgeEnabled: { type: Boolean, default: false },
      dpoEmail: { type: String, default: "dpo@campus.edu" },
      lastPurgeAt: { type: String, default: null },
    },
  },
  { timestamps: true }
);

const appointmentSchema = new mongoose.Schema<IAppointment>(
  {
    ticketId: { type: String, default: "" },
    studentName: { type: String, required: true },
    studentEmail: { type: String, default: "" },
    officerName: { type: String, required: true },
    officerRole: { type: String, default: "HOD" },
    department: { type: String, default: "General" },
    scheduledDate: { type: String, required: true },
    timeSlot: { type: String, required: true },
    mode: { type: String, enum: ["In-Person", "Video Call", "Counselling"], default: "In-Person" },
    status: { type: String, enum: ["Scheduled", "Completed", "Cancelled"], default: "Scheduled" },
    agenda: { type: String, default: "" },
    minutes: { type: String, default: "" },
    actionItems: { type: [String], default: [] },
    campusId: { type: String, default: "MAIN-BLR" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
  },
  { timestamps: true }
);

const campusAssetSchema = new mongoose.Schema<ICampusAsset>(
  {
    assetCode: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true },
    department: { type: String, default: "Academic Facilities" },
    location: { type: String, required: true },
    zone: { type: String, default: "Academic Block A" },
    campusId: { type: String, default: "MAIN-BLR" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    warrantyUntil: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Operational", "Needs Service", "Under Repair", "Retired"],
      default: "Operational",
    },
    lastMaintainedAt: { type: String, default: "" },
    nextServiceAt: { type: String, default: "" },
    repairCostTotal: { type: Number, default: 0 },
    purchaseDate: { type: String, default: "2023-07-01" },
    purchaseCost: { type: Number, default: 85000 },
    usefulLifeYears: { type: Number, default: 6 },
    salvageValue: { type: Number, default: 8500 },
    serviceIntervalDays: { type: Number, default: 90 },
    depreciationMethod: {
      type: String,
      enum: ["straight_line", "declining_balance"],
      default: "straight_line",
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

const budgetEntrySchema = new mongoose.Schema<IBudgetEntry>(
  {
    department: { type: String, required: true },
    campusId: { type: String, default: "MAIN-BLR" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    fiscalYear: { type: String, default: "2026-27" },
    allocatedAmount: { type: Number, default: 0 },
    spentAmount: { type: Number, default: 0 },
    ticketId: { type: String, default: "" },
    description: { type: String, default: "" },
    approvedBy: { type: String, default: "" },
    eSignatureHash: { type: String, default: "" },
  },
  { timestamps: true }
);

const pollSuggestionSchema = new mongoose.Schema<IPollSuggestion>(
  {
    type: { type: String, enum: ["poll", "suggestion"], default: "suggestion" },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    category: { type: String, default: "Other" },
    campusId: { type: String, default: "MAIN-BLR" },
    tenantId: { type: String, default: "default", lowercase: true, trim: true, index: true },
    options: {
      type: [
        {
          label: String,
          votes: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    votedBy: { type: [String], default: [] },
    upvotes: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ["Open", "Under Review", "Planned", "Implemented"],
      default: "Open",
    },
    authorName: { type: String, default: "Student" },
  },
  { timestamps: true }
);

const vectorDocumentSchema = new mongoose.Schema<IVectorDocument>(
  {
    docId: { type: String, required: true, unique: true, index: true },
    sourceType: {
      type: String,
      enum: ["kb", "resolved_complaint", "policy"],
      required: true,
      index: true,
    },
    sourceId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    content: { type: String, required: true },
    category: { type: String, default: "General" },
    embedding: { type: [Number], required: true, default: [] },
    contentHash: { type: String, required: true },
  },
  { timestamps: true }
);

const incidentClusterSchema = new mongoose.Schema<IIncidentCluster>(
  {
    cluster_id: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    campus_zone: { type: String, default: "Main Campus", trim: true },
    master_ticket_id: { type: String, required: true, trim: true },
    member_ticket_ids: { type: [String], default: [] },
    centroid_embedding: { type: [Number], default: [] },
    avg_similarity: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["Open", "In Progress", "Escalated", "Resolved"],
      default: "Open",
    },
    resolution_note: { type: String, default: "" },
    created_by: { type: String, default: "Triage Engine" },
  },
  { timestamps: true }
);

const triageRuleSchema = new mongoose.Schema<ITriageRule>(
  {
    rule_id: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    enabled: { type: Boolean, default: true },
    priorityOrder: { type: Number, default: 10 },
    matchMode: { type: String, enum: ["ALL", "ANY"], default: "ALL" },
    conditions: {
      type: [
        {
          field: { type: String, required: true },
          operator: { type: String, required: true },
          value: { type: mongoose.Schema.Types.Mixed, required: true },
        },
      ],
      default: [],
    },
    actions: {
      assignTo: { type: String, default: "" },
      setPriority: { type: String, default: "" },
      setDepartment: { type: String, default: "" },
      escalate: { type: Boolean, default: false },
      addTag: { type: String, default: "" },
      notifyRole: { type: String, default: "" },
    },
    createdBy: { type: String, default: "System" },
    lastTestedAt: { type: String, default: "" },
  },
  { timestamps: true }
);

const notificationTemplateSchema = new mongoose.Schema<INotificationTemplate>(
  {
    templateKey: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    eventType: { type: String, required: true, trim: true, index: true },
    variables: { type: [String], default: [] },
    enabled: { type: Boolean, default: true },
    locales: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: String, default: "System" },
  },
  { timestamps: true }
);

const notificationDeliveryLogSchema = new mongoose.Schema<INotificationDeliveryLog>(
  {
    deliveryId: { type: String, required: true, unique: true, index: true },
    jobId: { type: String, default: "", index: true },
    queueMode: { type: String, enum: ["bullmq", "in-memory"], default: "in-memory" },
    recipientId: { type: String, default: "" },
    recipientEmail: { type: String, default: "", index: true },
    recipientPhone: { type: String, default: "" },
    recipientRole: { type: String, default: "Student" },
    channel: {
      type: String,
      enum: ["In-App", "Email", "SMS", "WhatsApp", "WebPush"],
      required: true,
      index: true,
    },
    eventType: { type: String, required: true, index: true },
    templateKey: { type: String, default: "" },
    language: { type: String, enum: ["en", "kn", "hi", "ta"], default: "en" },
    ticketId: { type: String, default: "SYSTEM", index: true },
    provider: { type: String, default: "sandbox" },
    providerMessageId: { type: String, default: "", index: true },
    status: {
      type: String,
      enum: ["queued", "sent", "delivered", "failed", "opened", "suppressed"],
      default: "queued",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    lastError: { type: String, default: "" },
    subject: { type: String, default: "" },
    preview: { type: String, default: "" },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    openedAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

const notificationDeadLetterSchema = new mongoose.Schema<INotificationDeadLetter>(
  {
    dlqId: { type: String, required: true, unique: true, index: true },
    originalJobId: { type: String, required: true },
    deliveryId: { type: String, required: true, index: true },
    queueName: { type: String, default: "notifications-outbound" },
    channel: {
      type: String,
      enum: ["In-App", "Email", "SMS", "WhatsApp", "WebPush"],
      required: true,
    },
    eventType: { type: String, required: true },
    recipientEmail: { type: String, default: "" },
    recipientPhone: { type: String, default: "" },
    ticketId: { type: String, default: "SYSTEM" },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    attemptsMade: { type: Number, default: 1 },
    lastError: { type: String, required: true },
    stack: { type: String, default: "" },
    status: {
      type: String,
      enum: ["failed", "retrying", "replayed", "discarded"],
      default: "failed",
      index: true,
    },
    failedAt: { type: Date, default: () => new Date() },
    replayedAt: { type: Date, default: null },
    discardedAt: { type: Date, default: null },
    resolvedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

const cannedResponseSchema = new mongoose.Schema<ICannedResponse>(
  {
    shortcut: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: "General", trim: true },
    visibility: { type: String, enum: ["public", "internal"], default: "public" },
    body: { type: String, required: true },
    createdBy: { type: String, default: "System" },
    usageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const savedAnalyticsReportSchema = new mongoose.Schema<ISavedAnalyticsReport>(
  {
    report_id: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    dimension: {
      type: String,
      enum: ["category", "department", "campus_zone", "status", "priority", "assigned_to", "month"],
      required: true,
    },
    metric: {
      type: String,
      enum: [
        "count",
        "avg_resolution_hours",
        "avg_csat",
        "sla_compliance_pct",
        "overdue_count",
        "reopen_count",
      ],
      default: "count",
    },
    chartType: {
      type: String,
      enum: ["bar", "line", "area", "pie", "table"],
      default: "bar",
    },
    filters: {
      category: { type: String, default: "" },
      department: { type: String, default: "" },
      campus_zone: { type: String, default: "" },
      status: { type: String, default: "" },
      priority: { type: String, default: "" },
      isOverdue: { type: Boolean, default: undefined },
      dateFrom: { type: String, default: "" },
      dateTo: { type: String, default: "" },
    },
    isShared: { type: Boolean, default: true },
    createdBy: { type: String, default: "System" },
    createdByEmail: { type: String, default: "", index: true },
    clonedFrom: { type: String, default: "" },
    schedule: {
      enabled: { type: Boolean, default: false },
      frequency: { type: String, enum: ["weekly", "monthly"], default: "weekly" },
      dayOfWeek: { type: Number, default: 1 },
      dayOfMonth: { type: Number, default: 1 },
      hourUtc: { type: Number, default: 8 },
      cronExpression: { type: String, default: "0 8 * * 1" },
      recipients: { type: [String], default: [] },
      format: { type: String, enum: ["pdf", "excel", "csv"], default: "pdf" },
      lastRunAt: { type: String, default: null },
      nextRunAt: { type: String, default: null },
    },
  },
  { timestamps: true }
);

export const User: Model<IUser> =
  (mongoose.models.User as Model<IUser> | undefined) || mongoose.model<IUser>("User", userSchema);

export const Complaint: Model<IComplaint> =
  (mongoose.models.Complaint as Model<IComplaint> | undefined) ||
  mongoose.model<IComplaint>("Complaint", complaintSchema);

export const KnowledgeArticle: Model<IKnowledgeArticle> =
  (mongoose.models.KnowledgeArticle as Model<IKnowledgeArticle> | undefined) ||
  mongoose.model<IKnowledgeArticle>("KnowledgeArticle", knowledgeArticleSchema);

export const NotificationLog: Model<INotificationLog> =
  (mongoose.models.NotificationLog as Model<INotificationLog> | undefined) ||
  mongoose.model<INotificationLog>("NotificationLog", notificationLogSchema);

export const AuditLog: Model<IAuditLog> =
  (mongoose.models.AuditLog as Model<IAuditLog> | undefined) ||
  mongoose.model<IAuditLog>("AuditLog", auditLogSchema);

export const SystemConfig: Model<ISystemConfig> =
  (mongoose.models.SystemConfig as Model<ISystemConfig> | undefined) ||
  mongoose.model<ISystemConfig>("SystemConfig", systemConfigSchema);

export const Appointment: Model<IAppointment> =
  (mongoose.models.Appointment as Model<IAppointment> | undefined) ||
  mongoose.model<IAppointment>("Appointment", appointmentSchema);

export const CampusAsset: Model<ICampusAsset> =
  (mongoose.models.CampusAsset as Model<ICampusAsset> | undefined) ||
  mongoose.model<ICampusAsset>("CampusAsset", campusAssetSchema);

export const BudgetEntry: Model<IBudgetEntry> =
  (mongoose.models.BudgetEntry as Model<IBudgetEntry> | undefined) ||
  mongoose.model<IBudgetEntry>("BudgetEntry", budgetEntrySchema);

export const PollSuggestion: Model<IPollSuggestion> =
  (mongoose.models.PollSuggestion as Model<IPollSuggestion> | undefined) ||
  mongoose.model<IPollSuggestion>("PollSuggestion", pollSuggestionSchema);

export const VectorDocument: Model<IVectorDocument> =
  (mongoose.models.VectorDocument as Model<IVectorDocument> | undefined) ||
  mongoose.model<IVectorDocument>("VectorDocument", vectorDocumentSchema);

export const IncidentCluster: Model<IIncidentCluster> =
  (mongoose.models.IncidentCluster as Model<IIncidentCluster> | undefined) ||
  mongoose.model<IIncidentCluster>("IncidentCluster", incidentClusterSchema);

export const TriageRule: Model<ITriageRule> =
  (mongoose.models.TriageRule as Model<ITriageRule> | undefined) ||
  mongoose.model<ITriageRule>("TriageRule", triageRuleSchema);

export const NotificationTemplate: Model<INotificationTemplate> =
  (mongoose.models.NotificationTemplate as Model<INotificationTemplate> | undefined) ||
  mongoose.model<INotificationTemplate>("NotificationTemplate", notificationTemplateSchema);

export const NotificationDeliveryLog: Model<INotificationDeliveryLog> =
  (mongoose.models.NotificationDeliveryLog as Model<INotificationDeliveryLog> | undefined) ||
  mongoose.model<INotificationDeliveryLog>("NotificationDeliveryLog", notificationDeliveryLogSchema);

export const NotificationDeadLetter: Model<INotificationDeadLetter> =
  (mongoose.models.NotificationDeadLetter as Model<INotificationDeadLetter> | undefined) ||
  mongoose.model<INotificationDeadLetter>("NotificationDeadLetter", notificationDeadLetterSchema);

export const CannedResponse: Model<ICannedResponse> =
  (mongoose.models.CannedResponse as Model<ICannedResponse> | undefined) ||
  mongoose.model<ICannedResponse>("CannedResponse", cannedResponseSchema);

export const SavedAnalyticsReport: Model<ISavedAnalyticsReport> =
  (mongoose.models.SavedAnalyticsReport as Model<ISavedAnalyticsReport> | undefined) ||
  mongoose.model<ISavedAnalyticsReport>("SavedAnalyticsReport", savedAnalyticsReportSchema);

export const RoleDefinition: Model<IRoleDefinition> =
  (mongoose.models.RoleDefinition as Model<IRoleDefinition> | undefined) ||
  mongoose.model<IRoleDefinition>("RoleDefinition", roleDefinitionSchema);

export const ConsentRecord: Model<IConsentRecord> =
  (mongoose.models.ConsentRecord as Model<IConsentRecord> | undefined) ||
  mongoose.model<IConsentRecord>("ConsentRecord", consentRecordSchema);

export const ErasureRequest: Model<IErasureRequest> =
  (mongoose.models.ErasureRequest as Model<IErasureRequest> | undefined) ||
  mongoose.model<IErasureRequest>("ErasureRequest", erasureRequestSchema);

export interface BackendModels {
  ROLES: typeof ROLES;
  User: typeof User;
  Complaint: typeof Complaint;
  KnowledgeArticle: typeof KnowledgeArticle;
  NotificationLog: typeof NotificationLog;
  AuditLog: typeof AuditLog;
  SystemConfig: typeof SystemConfig;
  Appointment: typeof Appointment;
  CampusAsset: typeof CampusAsset;
  BudgetEntry: typeof BudgetEntry;
  PollSuggestion: typeof PollSuggestion;
  VectorDocument: typeof VectorDocument;
  IncidentCluster: typeof IncidentCluster;
  TriageRule: typeof TriageRule;
  NotificationTemplate: typeof NotificationTemplate;
  NotificationDeliveryLog: typeof NotificationDeliveryLog;
  NotificationDeadLetter: typeof NotificationDeadLetter;
  CannedResponse: typeof CannedResponse;
  SavedAnalyticsReport: typeof SavedAnalyticsReport;
  RoleDefinition: typeof RoleDefinition;
  ConsentRecord: typeof ConsentRecord;
  ErasureRequest: typeof ErasureRequest;
  HostelRoom: typeof HostelRoom;
  HostelRoomChangeRequest: typeof HostelRoomChangeRequest;
  HostelVisitorLog: typeof HostelVisitorLog;
  HostelLeavePass: typeof HostelLeavePass;
  MessMenuItem: typeof MessMenuItem;
  MessMealRating: typeof MessMealRating;
  MessHygieneInspection: typeof MessHygieneInspection;
  BusRoute: typeof BusRoute;
  LostFoundItem: typeof LostFoundItem;
  StatutoryCase: typeof StatutoryCase;
  IotDevice: typeof IotDevice;
  SensorTelemetryBucket: typeof SensorTelemetryBucket;
  SensorAlertRule: typeof SensorAlertRule;
  PreventiveWorkOrder: typeof PreventiveWorkOrder;
  SparePart: typeof SparePart;
  FloorPlan: typeof FloorPlan;
  ChatChannelLink: typeof ChatChannelLink;
  CalendarConnection: typeof CalendarConnection;
  ErpConnector: typeof ErpConnector;
  ErpSyncRun: typeof ErpSyncRun;
  CourseEnrollment: typeof CourseEnrollment;
  OutboundWebhook: typeof OutboundWebhook;
  WebhookDeliveryLog: typeof WebhookDeliveryLog;
  DeveloperApiKey: typeof DeveloperApiKey;
  ApiKeyUsageLog: typeof ApiKeyUsageLog;
  InboundEmailMessage: typeof InboundEmailMessage;
  MobileDeviceToken: typeof MobileDeviceToken;
  SosLiveLocationSession: typeof SosLiveLocationSession;
  Tenant: typeof Tenant;
  StorageObjectRecord: typeof StorageObjectRecord;
  StorageLifecycleRule: typeof StorageLifecycleRule;
  FeatureFlag: typeof FeatureFlag;
}

export const models: BackendModels = {
  ROLES,
  User,
  Complaint,
  KnowledgeArticle,
  NotificationLog,
  AuditLog,
  SystemConfig,
  Appointment,
  CampusAsset,
  BudgetEntry,
  PollSuggestion,
  VectorDocument,
  IncidentCluster,
  TriageRule,
  NotificationTemplate,
  NotificationDeliveryLog,
  NotificationDeadLetter,
  CannedResponse,
  SavedAnalyticsReport,
  RoleDefinition,
  ConsentRecord,
  ErasureRequest,
  HostelRoom,
  HostelRoomChangeRequest,
  HostelVisitorLog,
  HostelLeavePass,
  MessMenuItem,
  MessMealRating,
  MessHygieneInspection,
  BusRoute,
  LostFoundItem,
  StatutoryCase,
  IotDevice,
  SensorTelemetryBucket,
  SensorAlertRule,
  PreventiveWorkOrder,
  SparePart,
  FloorPlan,
  ChatChannelLink,
  CalendarConnection,
  ErpConnector,
  ErpSyncRun,
  CourseEnrollment,
  OutboundWebhook,
  WebhookDeliveryLog,
  DeveloperApiKey,
  ApiKeyUsageLog,
  InboundEmailMessage,
  MobileDeviceToken,
  SosLiveLocationSession,
  Tenant,
  StorageObjectRecord,
  StorageLifecycleRule,
  FeatureFlag,
};
