import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;
const ticketIdParam = z.string().trim().min(1, "Complaint ID is required").max(64);
const objectIdParam = z.string().trim().regex(objectIdRegex, "Invalid record ID");

export const triggerSosSchema = {
  body: z.object({
    sos_type: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    campus_zone: z.string().trim().max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    student_name: z.string().trim().max(120).optional(),
    student_id: z.string().trim().max(64).optional(),
    student_phone: z.string().trim().max(32).optional(),
  }),
};

export const parentConsentSchema = {
  params: z.object({ id: ticketIdParam }),
  body: z.object({
    enabled: z.boolean().optional().default(true),
  }),
};

export const parentTrackQuerySchema = {
  query: z.object({
    ticketId: z
      .string({ required_error: "Both ticketId and parent accessCode are required" })
      .trim()
      .min(1, "Both ticketId and parent accessCode are required")
      .max(64),
    accessCode: z
      .string({ required_error: "Both ticketId and parent accessCode are required" })
      .trim()
      .min(1, "Both ticketId and parent accessCode are required")
      .max(32),
  }),
};

export const addSubtaskSchema = {
  params: z.object({ id: ticketIdParam }),
  body: z.object({
    title: z
      .string({ required_error: "Subtask title is required" })
      .trim()
      .min(1, "Subtask title is required")
      .max(240),
    assignee: z.string().trim().max(120).optional(),
  }),
};

export const updateSubtaskSchema = {
  params: z.object({
    id: ticketIdParam,
    subId: objectIdParam,
  }),
  body: z.object({
    status: z.enum(["Pending", "In Progress", "Done"]).optional(),
  }),
};

export const esignComplaintSchema = {
  params: z.object({ id: ticketIdParam }),
  body: z.object({
    statement: z.string().trim().max(1000).optional(),
  }),
};

export const addEvidenceSchema = {
  params: z.object({ id: ticketIdParam }),
  body: z.object({
    file: z.object({
      url: z.string().trim().min(1, "Attachment URL is required").max(1000),
      filename: z.string().trim().max(260).optional(),
      originalName: z.string().trim().max(260).optional(),
      mimeType: z.string().trim().max(160).optional(),
      size: z.coerce.number().min(0).optional(),
      sha256: z.string().trim().max(128).optional(),
      aiMediaTags: z.array(z.string().max(80)).max(12).optional(),
    }),
    accessLevel: z.enum(["public", "internal", "restricted"]).optional(),
  }),
};

export const complaintParamOnlySchema = {
  params: z.object({ id: ticketIdParam }),
};

export const createAppointmentSchema = {
  body: z.object({
    ticketId: z.string().trim().max(64).optional(),
    studentName: z.string().trim().max(120).optional(),
    officerName: z
      .string({ required_error: "Officer, date, and time slot are required" })
      .trim()
      .min(1, "Officer name is required")
      .max(120),
    officerRole: z.string().trim().max(60).optional(),
    department: z.string().trim().max(120).optional(),
    scheduledDate: z
      .string({ required_error: "Officer, date, and time slot are required" })
      .trim()
      .min(1, "Scheduled date is required")
      .max(40),
    timeSlot: z
      .string({ required_error: "Officer, date, and time slot are required" })
      .trim()
      .min(1, "Time slot is required")
      .max(40),
    mode: z.enum(["In-Person", "Video Call", "Counselling"]).optional(),
    agenda: z.string().trim().max(1000).optional(),
    campusId: z.string().trim().max(64).optional(),
  }),
};

export const updateAppointmentSchema = {
  params: z.object({ id: objectIdParam }),
  body: z.object({
    status: z.enum(["Scheduled", "Completed", "Cancelled"]).optional(),
    minutes: z.string().max(4000).optional(),
    actionItems: z.array(z.string().trim().max(300)).max(50).optional(),
  }),
};

export const createPollSchema = {
  body: z.object({
    type: z.enum(["poll", "suggestion"]).optional(),
    title: z
      .string({ required_error: "Title is required" })
      .trim()
      .min(1, "Title is required")
      .max(200),
    description: z.string().trim().max(2000).optional(),
    category: z.string().trim().max(80).optional(),
    options: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
    campusId: z.string().trim().max(64).optional(),
  }),
};

export const votePollSchema = {
  params: z.object({ id: objectIdParam }),
  body: z.object({
    optionIndex: z.coerce.number().int().min(0).max(20).optional(),
  }),
};

export const createAssetSchema = {
  body: z.object({
    assetCode: z
      .string({ required_error: "Asset code, name, and location are required" })
      .trim()
      .min(1, "Asset code is required")
      .max(64),
    name: z
      .string({ required_error: "Asset code, name, and location are required" })
      .trim()
      .min(1, "Asset name is required")
      .max(160),
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    location: z
      .string({ required_error: "Asset code, name, and location are required" })
      .trim()
      .min(1, "Location is required")
      .max(200),
    zone: z.string().trim().max(120).optional(),
    warrantyUntil: z.string().trim().max(40).optional(),
    status: z.enum(["Operational", "Needs Service", "Under Repair", "Retired"]).optional(),
    nextServiceAt: z.string().trim().max(40).optional(),
    repairCostTotal: z.coerce.number().min(0).max(100_000_000).optional(),
  }),
};

export const updateAssetSchema = {
  params: z.object({ id: objectIdParam }),
  body: z.object({
    name: z.string().trim().min(1).max(160).optional(),
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    location: z.string().trim().max(200).optional(),
    zone: z.string().trim().max(120).optional(),
    warrantyUntil: z.string().trim().max(40).optional(),
    status: z.enum(["Operational", "Needs Service", "Under Repair", "Retired"]).optional(),
    lastMaintainedAt: z.string().trim().max(40).optional(),
    nextServiceAt: z.string().trim().max(40).optional(),
    repairCostTotal: z.coerce.number().min(0).max(100_000_000).optional(),
    notes: z.string().trim().max(2000).optional(),
  }),
};

export const createBudgetSchema = {
  body: z.object({
    department: z
      .string({ required_error: "Department is required" })
      .trim()
      .min(1, "Department is required")
      .max(120),
    allocatedAmount: z.coerce.number().min(0).max(1_000_000_000).optional(),
    spentAmount: z.coerce.number().min(0).max(1_000_000_000).optional(),
    ticketId: z.string().trim().max(64).optional(),
    description: z.string().trim().max(1000).optional(),
  }),
};

export const createCampusSchema = {
  body: z.object({
    campusId: z
      .string({ required_error: "campusId and name are required" })
      .trim()
      .min(1, "campusId is required")
      .max(40),
    name: z
      .string({ required_error: "campusId and name are required" })
      .trim()
      .min(1, "Campus name is required")
      .max(160),
    code: z.string().trim().max(32).optional(),
    city: z.string().trim().max(100).optional(),
    activeStudents: z.coerce.number().int().min(0).max(500_000).optional(),
  }),
};

export const complianceReportQuerySchema = {
  query: z.object({
    framework: z.enum(["NAAC", "NBA", "IQAC"]).optional().default("NAAC"),
  }),
};

export const drRestoreSchema = {
  body: z.object({
    version: z.string().max(40).optional(),
    exportedAt: z.string().max(64).optional(),
    checksumSha256: z.string().trim().min(1, "Snapshot checksumSha256 is required").max(128),
    recordCounts: z.record(z.number()).optional(),
    payload: z.record(z.unknown()),
  }),
};

export type TriggerSosDto = z.infer<typeof triggerSosSchema.body>;
export type ParentConsentDto = z.infer<typeof parentConsentSchema.body>;
export type AddSubtaskDto = z.infer<typeof addSubtaskSchema.body>;
export type UpdateSubtaskDto = z.infer<typeof updateSubtaskSchema.body>;
export type EsignComplaintDto = z.infer<typeof esignComplaintSchema.body>;
export type AddEvidenceDto = z.infer<typeof addEvidenceSchema.body>;
export type CreateAppointmentDto = z.infer<typeof createAppointmentSchema.body>;
export type UpdateAppointmentDto = z.infer<typeof updateAppointmentSchema.body>;
export type CreatePollDto = z.infer<typeof createPollSchema.body>;
export type VotePollDto = z.infer<typeof votePollSchema.body>;
export type CreateAssetDto = z.infer<typeof createAssetSchema.body>;
export type UpdateAssetDto = z.infer<typeof updateAssetSchema.body>;
export type CreateBudgetDto = z.infer<typeof createBudgetSchema.body>;
export type CreateCampusDto = z.infer<typeof createCampusSchema.body>;
export type DrRestoreDto = z.infer<typeof drRestoreSchema.body>;
