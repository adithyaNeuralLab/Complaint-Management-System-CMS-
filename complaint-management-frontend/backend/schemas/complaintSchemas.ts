import { z } from "zod";

const STATUS_VALUES = ["Pending", "In Progress", "Escalated", "Resolved"] as const;
const PRIORITY_VALUES = ["High", "Medium", "Low"] as const;

const emptyToUndefined = (val: unknown): unknown => (val === "" ? undefined : val);

const optionalRatingScale = z.preprocess(
  emptyToUndefined,
  z.coerce.number().int().min(1).max(5).optional()
);

export const complaintIdParamsSchema = {
  params: z.object({
    complaint_id: z.string().trim().min(1, "Complaint ID is required").max(64),
  }),
};

export const trackParamsSchema = {
  params: z.object({
    ticketId: z.string().trim().min(1, "Ticket ID or tracking token is required").max(64),
  }),
};

export const checkDuplicatesSchema = {
  body: z.object({
    description: z.string().trim().max(5000).default(""),
  }),
};

export const statsQuerySchema = {
  query: z.object({
    scope: z.preprocess(emptyToUndefined, z.enum(["all", "mine"]).optional()),
  }),
};

export const listComplaintsQuerySchema = {
  query: z.object({
    status: z.string().trim().max(40).optional(),
    priority: z.string().trim().max(40).optional(),
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    search: z.string().trim().max(120).optional(),
    sortBy: z.string().trim().max(40).optional(),
    order: z.preprocess(emptyToUndefined, z.enum(["asc", "desc"]).optional()),
    includeArchived: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),
    mine: z.preprocess(emptyToUndefined, z.enum(["true", "false"]).optional()),
  }),
};

export const attachmentInputSchema = z
  .object({
    url: z.string().max(1000),
    filename: z.string().max(260).optional(),
    originalName: z.string().max(260).optional(),
    mimeType: z.string().max(160).optional(),
    size: z.coerce.number().min(0).optional(),
    uploadedAt: z.string().max(64).optional(),
    sha256: z.string().max(128).optional(),
    version: z.coerce.number().int().min(1).optional(),
    accessLevel: z.string().max(32).optional(),
    aiMediaTags: z.array(z.string().max(80)).max(12).optional(),
  })
  .passthrough();

export const createComplaintSchema = {
  body: z.object({
    complaint_id: z.string().trim().max(64).optional(),
    student_name: z.string().trim().max(120).optional(),
    student_id: z.string().trim().max(64).optional(),
    student_email: z.string().trim().max(254).optional(),
    student_phone: z.string().trim().max(32).optional(),
    is_anonymous: z.boolean().optional(),
    is_emergency: z.boolean().optional(),
    sos_type: z.string().trim().max(120).optional(),
    is_confidential: z.boolean().optional(),
    campusId: z.string().trim().max(64).optional(),
    parent_consent_enabled: z.boolean().optional(),
    asset_id: z.string().trim().max(64).optional(),
    estimated_cost: z.coerce.number().min(0).max(100_000_000).optional(),
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    campus_zone: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    description: z
      .string({ required_error: "Description must be at least 5 characters long" })
      .trim()
      .min(5, "Description must be at least 5 characters long")
      .max(5000, "Description must be at most 5000 characters"),
    urgency: optionalRatingScale,
    severity: optionalRatingScale,
    impact: optionalRatingScale,
    priority: z.preprocess(emptyToUndefined, z.enum(PRIORITY_VALUES).optional()),
    assigned_to: z.string().trim().max(120).optional(),
    auto_balance: z.boolean().optional(),
    date_submitted: z.string().trim().max(40).optional(),
    attachments: z.array(attachmentInputSchema).max(10).optional(),
  }),
};

export const bulkStatusSchema = {
  body: z.object({
    complaint_ids: z
      .array(z.string().trim().min(1))
      .min(1, "complaint_ids array is required")
      .max(200),
    status: z.enum(STATUS_VALUES, {
      errorMap: () => ({ message: "Invalid target status" }),
    }),
    feedback: z.string().trim().max(2000).optional(),
  }),
};

export const bulkDeleteSchema = {
  body: z.object({
    complaint_ids: z
      .array(z.string().trim().min(1))
      .min(1, "complaint_ids array is required")
      .max(200),
  }),
};

export const updateComplaintSchema = {
  params: complaintIdParamsSchema.params,
  body: z.object({
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    campus_zone: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    description: z.string().trim().min(5).max(5000).optional(),
    urgency: optionalRatingScale,
    severity: optionalRatingScale,
    impact: optionalRatingScale,
    priority_score: z.coerce.number().min(1).max(125).optional(),
    priority: z.preprocess(emptyToUndefined, z.enum(PRIORITY_VALUES).optional()),
    status: z.preprocess(emptyToUndefined, z.enum(STATUS_VALUES).optional()),
    assigned_to: z.string().trim().max(120).optional(),
    resolution_date: z.union([z.null(), z.string().trim().max(40)]).optional(),
    feedback: z.string().trim().max(2000).optional(),
    rating: z
      .union([
        z.null(),
        z.coerce
          .number()
          .min(1, "Rating must be between 1 and 5")
          .max(5, "Rating must be between 1 and 5"),
      ])
      .optional(),
    attachments: z.array(attachmentInputSchema).max(10).optional(),
    actor: z.string().trim().max(120).optional(),
    expected_version: z.coerce.number().int().min(1).optional(),
  }),
};

export const reopenComplaintSchema = {
  params: complaintIdParamsSchema.params,
  body: z.object({
    reason: z
      .string({ required_error: "Please provide a reason for reopening (at least 5 characters)." })
      .trim()
      .min(5, "Please provide a reason for reopening (at least 5 characters).")
      .max(2000),
    overrideWindow: z.boolean().optional(),
  }),
};

export const approvalSchema = {
  params: complaintIdParamsSchema.params,
  body: z.object({
    action: z.enum(["request", "approve", "reject"], {
      errorMap: () => ({
        message: "Invalid approval action. Must be request, approve, or reject.",
      }),
    }),
    targetDepartment: z.string().trim().max(120).optional(),
    note: z.string().trim().max(1000).optional(),
  }),
};

export const surveySchema = {
  params: complaintIdParamsSchema.params,
  body: z.object({
    overall: z.coerce.number().min(1).max(5).optional(),
    speed: z.coerce.number().min(1).max(5).optional(),
    quality: z.coerce.number().min(1).max(5).optional(),
    courtesy: z.coerce.number().min(1).max(5).optional(),
    nps: z.coerce.number().int().min(0).max(10).optional(),
    categoryResponses: z
      .array(
        z.object({
          questionId: z.string().trim().min(1).max(60),
          prompt: z.string().trim().min(1).max(300),
          answer: z.union([z.string().max(1000), z.number(), z.boolean()]),
        })
      )
      .max(15)
      .optional(),
    comment: z.string().trim().max(2000).optional(),
  }),
};

const commentAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  originalName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  size: z.coerce.number().min(0).max(20 * 1024 * 1024),
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (u) => u.startsWith("/uploads/") || u.startsWith("https://"),
      "Attachment URL must be a local /uploads/ path or HTTPS URL"
    ),
});

export const commentSchema = {
  params: complaintIdParamsSchema.params,
  body: z.object({
    message: z
      .string({ required_error: "Comment message is required" })
      .trim()
      .min(1, "Comment message is required")
      .max(2000, "Comment must be at most 2000 characters"),
    visibility: z.enum(["public", "internal"]).optional(),
    attachments: z.array(commentAttachmentSchema).max(5).optional(),
  }),
};

export type CreateComplaintDto = z.infer<typeof createComplaintSchema.body>;
export type UpdateComplaintDto = z.infer<typeof updateComplaintSchema.body>;
export type ListComplaintsQueryDto = z.infer<typeof listComplaintsQuerySchema.query>;
export type BulkStatusDto = z.infer<typeof bulkStatusSchema.body>;
export type BulkDeleteDto = z.infer<typeof bulkDeleteSchema.body>;
export type ReopenComplaintDto = z.infer<typeof reopenComplaintSchema.body>;
export type ApprovalDto = z.infer<typeof approvalSchema.body>;
export type SurveyDto = z.infer<typeof surveySchema.body>;
export type CommentDto = z.infer<typeof commentSchema.body>;
