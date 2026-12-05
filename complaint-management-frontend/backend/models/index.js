const mongoose = require("mongoose");

const ROLES = [
  "Student",
  "Faculty",
  "Department Coordinator",
  "HOD",
  "Administrator",
];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, default: "Student" },
    department: { type: String, default: "General" },
    studentOrStaffId: { type: String, default: "" },
    phone: { type: String, default: "" },
    whatsapp: { type: String, default: "" },
    isAvailable: { type: Boolean, default: true },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    refreshTokens: { type: [String], default: [] },
  },
  { timestamps: true }
);

const historyEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    status: { type: String, default: "" },
    note: { type: String, default: "" },
    actor: { type: String, default: "System" },
    timestamp: { type: String, required: true },
  },
  { _id: false }
);

const commentSchema = new mongoose.Schema(
  {
    author: { type: String, required: true, trim: true },
    role: { type: String, default: "Staff" },
    message: { type: String, required: true, trim: true },
    created_at: { type: String, required: true },
  },
  { _id: true }
);

const attachmentSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    url: { type: String, required: true },
    uploadedAt: { type: String, required: true },
  },
  { _id: false }
);

const complaintSchema = new mongoose.Schema(
  {
    complaint_id: { type: String, required: true, unique: true, trim: true },
    tracking_token: { type: String, default: "" },
    reporter_user_id: { type: String, default: "" },
    reporter_role: { type: String, default: "Student" },
    is_anonymous: { type: Boolean, default: false },
    anon_alias: { type: String, default: "" },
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
      comment: { type: String, default: "" },
      submittedAt: { type: String, default: "" },
    },
    is_archived: { type: Boolean, default: false },
    archived_at: { type: String, default: null },
    history: { type: [historyEntrySchema], default: [] },
    comments: { type: [commentSchema], default: [] },
  },
  { timestamps: true }
);

const knowledgeArticleSchema = new mongoose.Schema(
  {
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

const notificationLogSchema = new mongoose.Schema(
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

const auditLogSchema = new mongoose.Schema(
  {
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

const systemConfigSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: "default" },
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
  },
  { timestamps: true }
);

module.exports = {
  ROLES,
  User: mongoose.model("User", userSchema),
  Complaint: mongoose.model("Complaint", complaintSchema),
  KnowledgeArticle: mongoose.model("KnowledgeArticle", knowledgeArticleSchema),
  NotificationLog: mongoose.model("NotificationLog", notificationLogSchema),
  AuditLog: mongoose.model("AuditLog", auditLogSchema),
  SystemConfig: mongoose.model("SystemConfig", systemConfigSchema),
};
