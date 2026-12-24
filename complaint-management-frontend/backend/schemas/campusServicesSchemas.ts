import { z } from "zod";

// 1. HOSTEL SCHEMAS
export const createHostelRoomSchema = z.object({
  roomCode: z.string().trim().min(2).max(32),
  block: z.string().trim().min(2).max(60),
  floor: z.coerce.number().int().min(0).max(20).default(1),
  capacity: z.coerce.number().int().min(1).max(8).default(2),
  wardenName: z.string().trim().max(100).default("Hostel Warden"),
  wardenEmail: z.string().trim().email().default("warden@campus.edu"),
  amenities: z.array(z.string().trim().max(50)).max(20).default([]),
});

export const roomCodeParamsSchema = z.object({
  roomCode: z.string().trim().min(2).max(32),
});

export const createRoomChangeSchema = z.object({
  currentRoom: z.string().trim().min(2).max(32),
  requestedRoom: z.string().trim().min(2).max(32),
  reason: z.string().trim().min(5).max(500),
});

export const reviewDecisionSchema = z.object({
  decision: z.enum(["Approved", "Rejected"]),
  reviewNote: z.string().trim().max(400).default(""),
});

export const idParamsSchema = z.object({
  id: z.string().trim().min(2).max(64),
});

export const roomMaintenanceSchema = z.object({
  description: z.string().trim().min(6).max(1000),
  priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
});

export const createVisitorLogSchema = z.object({
  block: z.string().trim().min(2).max(60),
  roomCode: z.string().trim().min(2).max(32),
  studentName: z.string().trim().min(2).max(100),
  visitorName: z.string().trim().min(2).max(100),
  relation: z.string().trim().min(2).max(60),
  idProofType: z.string().trim().max(60).default("Aadhaar / Campus Pass"),
  visitorPhone: z.string().trim().max(32).default(""),
});

export const createLeavePassSchema = z.object({
  block: z.string().trim().min(2).max(60),
  roomCode: z.string().trim().min(2).max(32),
  passType: z.enum(["Night-Out", "Home Leave", "Medical"]).default("Night-Out"),
  fromDate: z.string().trim().min(8).max(40),
  toDate: z.string().trim().min(8).max(40),
  destination: z.string().trim().min(2).max(160),
  reason: z.string().trim().min(4).max(400),
  parentEmail: z.string().trim().email(),
  parentPhone: z.string().trim().max(32).default(""),
});

// 2. MESS / CANTEEN SCHEMAS
export const upsertMessMenuSchema = z.object({
  vendorName: z.string().trim().min(2).max(100),
  dayOfWeek: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
  mealType: z.enum(["Breakfast", "Lunch", "Snacks", "Dinner"]),
  items: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
  caloriesEstimate: z.coerce.number().int().min(100).max(3000).default(650),
});

export const createMessRatingSchema = z.object({
  vendorName: z.string().trim().min(2).max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mealType: z.enum(["Breakfast", "Lunch", "Snacks", "Dinner"]),
  tasteRating: z.coerce.number().int().min(1).max(5),
  hygieneRating: z.coerce.number().int().min(1).max(5),
  portionRating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(400).default(""),
});

export const createHygieneInspectionSchema = z.object({
  vendorName: z.string().trim().min(2).max(100),
  checklistItems: z
    .array(
      z.object({
        item: z.string().trim().min(2).max(160),
        passed: z.boolean(),
        note: z.string().trim().max(200).default(""),
      })
    )
    .min(1)
    .max(30),
  correctiveAction: z.string().trim().max(500).default(""),
});

// 3. TRANSPORT SCHEMAS
export const createBusRouteSchema = z.object({
  routeCode: z.string().trim().min(2).max(24),
  name: z.string().trim().min(3).max(120),
  vehicleNumber: z.string().trim().min(4).max(32),
  driverName: z.string().trim().min(2).max(80),
  driverPhone: z.string().trim().max(32).default(""),
  stops: z.array(z.string().trim().min(1).max(80)).min(2).max(30),
  scheduleSummary: z.string().trim().max(160).default(""),
});

export const routeCodeParamsSchema = z.object({
  routeCode: z.string().trim().min(2).max(24),
});

export const reportBusDelaySchema = z.object({
  delayMinutes: z.coerce.number().int().min(1).max(240),
  stopName: z.string().trim().min(2).max(100),
  note: z.string().trim().max(300).default(""),
});

export const reportBusIncidentSchema = z.object({
  stopName: z.string().trim().min(2).max(100),
  description: z.string().trim().min(6).max(1000),
  priority: z.enum(["High", "Medium", "Low"]).default("High"),
});

// 4. LOST & FOUND SCHEMAS
export const createLostFoundSchema = z.object({
  type: z.enum(["Lost", "Found"]),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(6).max(800),
  category: z.string().trim().min(2).max(60),
  location: z.string().trim().min(2).max(120),
  photoUrl: z
    .string()
    .trim()
    .max(400)
    .refine((v) => !v || v.startsWith("/uploads/") || v.startsWith("https://"), "Photo URL must be /uploads/ or https://")
    .default(""),
  visualTags: z.array(z.string().trim().max(40)).max(20).optional(),
  colorTags: z.array(z.string().trim().max(30)).max(10).optional(),
  expiryDays: z.coerce.number().int().min(1).max(180).default(30),
});

export const submitClaimSchema = z.object({
  claimProof: z.string().trim().min(6, "Provide proof of ownership").max(600),
});

export const verifyClaimSchema = z.object({
  decision: z.enum(["Approve", "Reject"]),
});

// 5. STATUTORY CELL (ANTI-RAGGING / ICC / SC-ST) SCHEMAS
export const createStatutoryCaseSchema = z.object({
  cellType: z.enum(["Anti-Ragging", "ICC", "SC-ST"]),
  summary: z.string().trim().min(10, "Please provide incident details").max(2000),
  respondentDescription: z.string().trim().max(400).default(""),
  incidentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  location: z.string().trim().min(2).max(160),
});

export const updateStatutoryCaseSchema = z.object({
  status: z
    .enum(["Filed", "Preliminary Inquiry", "Hearing Scheduled", "Action Taken", "Closed"])
    .optional(),
  assignedCommitteeMember: z.string().trim().max(100).optional(),
  hearingNote: z.string().trim().max(1000).optional(),
  actionTakenSummary: z.string().trim().max(1000).optional(),
});

export const addStatutoryEvidenceSchema = z.object({
  title: z.string().trim().min(2).max(160),
  fileUrl: z
    .string()
    .trim()
    .min(4)
    .max(400)
    .refine((v) => v.startsWith("/uploads/") || v.startsWith("https://"), "Evidence URL must be /uploads/ or https://"),
  mimeType: z.string().trim().max(100).default("application/pdf"),
  sha256: z.string().trim().max(64).optional(),
  note: z.string().trim().max(600).default(""),
});

export const crossSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
});

export type CreateHostelRoomDto = z.infer<typeof createHostelRoomSchema>;
export type CreateRoomChangeDto = z.infer<typeof createRoomChangeSchema>;
export type ReviewDecisionDto = z.infer<typeof reviewDecisionSchema>;
export type RoomMaintenanceDto = z.infer<typeof roomMaintenanceSchema>;
export type CreateVisitorLogDto = z.infer<typeof createVisitorLogSchema>;
export type CreateLeavePassDto = z.infer<typeof createLeavePassSchema>;
export type UpsertMessMenuDto = z.infer<typeof upsertMessMenuSchema>;
export type CreateMessRatingDto = z.infer<typeof createMessRatingSchema>;
export type CreateHygieneInspectionDto = z.infer<typeof createHygieneInspectionSchema>;
export type CreateBusRouteDto = z.infer<typeof createBusRouteSchema>;
export type ReportBusDelayDto = z.infer<typeof reportBusDelaySchema>;
export type ReportBusIncidentDto = z.infer<typeof reportBusIncidentSchema>;
export type CreateLostFoundDto = z.infer<typeof createLostFoundSchema>;
export type SubmitClaimDto = z.infer<typeof submitClaimSchema>;
export type VerifyClaimDto = z.infer<typeof verifyClaimSchema>;
export type CreateStatutoryCaseDto = z.infer<typeof createStatutoryCaseSchema>;
export type UpdateStatutoryCaseDto = z.infer<typeof updateStatutoryCaseSchema>;
export type AddStatutoryEvidenceDto = z.infer<typeof addStatutoryEvidenceSchema>;
