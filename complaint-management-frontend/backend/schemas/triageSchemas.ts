import { z } from "zod";

const CONDITION_FIELDS = [
  "category",
  "campus_zone",
  "priority",
  "status",
  "description",
  "location",
  "sentiment_label",
  "upvote_count",
  "age_hours",
  "is_emergency",
  "is_confidential",
] as const;

const CONDITION_OPERATORS = ["equals", "not_equals", "contains", "gte", "lte", "in"] as const;

const triageConditionSchema = z.object({
  field: z.enum(CONDITION_FIELDS),
  operator: z.enum(CONDITION_OPERATORS),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
});

const triageActionsSchema = z.object({
  assignTo: z.string().trim().max(120).optional(),
  setPriority: z.enum(["High", "Medium", "Low"]).optional(),
  setDepartment: z.string().trim().max(120).optional(),
  escalate: z.boolean().optional(),
  addTag: z.string().trim().max(60).optional(),
  notifyRole: z.string().trim().max(60).optional(),
});

export const runClustersSchema = {
  body: z.object({
    similarityThreshold: z.coerce.number().min(0.25).max(0.95).optional().default(0.48),
    minClusterSize: z.coerce.number().int().min(2).max(20).optional().default(2),
    includeResolved: z.boolean().optional().default(false),
  }),
};

export const propagateClusterSchema = {
  params: z.object({
    clusterId: z.string().trim().min(3).max(40),
  }),
  body: z.object({
    status: z.enum(["Pending", "In Progress", "Escalated", "Resolved"]),
    feedback: z.string().trim().max(2000).optional().default(""),
  }),
};

export const smartAssignSchema = {
  body: z.object({
    complaintId: z.string().trim().max(64).optional(),
    category: z.string().trim().max(80).optional(),
    department: z.string().trim().max(120).optional(),
    description: z.string().trim().max(5000).optional(),
    location: z.string().trim().max(200).optional(),
    campus_zone: z.string().trim().max(120).optional(),
    apply: z.boolean().optional().default(true),
    currentHour: z.coerce.number().int().min(0).max(23).optional(),
  }),
};

export const atRiskQuerySchema = {
  query: z.object({
    horizonHours: z.coerce.number().min(1).max(168).optional().default(12),
    minProbability: z.coerce.number().min(0).max(1).optional().default(0.45),
  }),
};

export const rescoreSchema = {
  body: z.object({
    complaintId: z.string().trim().max(64).optional(),
    apply: z.boolean().optional().default(true),
  }),
};

export const createTriageRuleSchema = {
  body: z.object({
    name: z.string().trim().min(2, "Rule name is required").max(120),
    description: z.string().trim().max(500).optional().default(""),
    enabled: z.boolean().optional().default(true),
    priorityOrder: z.coerce.number().int().min(1).max(1000).optional().default(10),
    matchMode: z.enum(["ALL", "ANY"]).optional().default("ALL"),
    conditions: z.array(triageConditionSchema).min(1, "At least one condition is required").max(10),
    actions: triageActionsSchema,
  }),
};

export const ruleIdParamsSchema = {
  params: z.object({
    ruleId: z.string().trim().min(2).max(64),
  }),
};

export const updateTriageRuleSchema = {
  params: ruleIdParamsSchema.params,
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    enabled: z.boolean().optional(),
    priorityOrder: z.coerce.number().int().min(1).max(1000).optional(),
    matchMode: z.enum(["ALL", "ANY"]).optional(),
    conditions: z.array(triageConditionSchema).min(1).max(10).optional(),
    actions: triageActionsSchema.optional(),
  }),
};

export const simulateRuleSchema = {
  body: z.object({
    ruleId: z.string().trim().max(64).optional(),
    name: z.string().trim().max(120).optional().default("Draft Rule"),
    matchMode: z.enum(["ALL", "ANY"]).optional().default("ALL"),
    conditions: z.array(triageConditionSchema).min(1).max(10).optional(),
    actions: triageActionsSchema.optional().default({}),
  }),
};

export const evaluateQuerySchema = {
  query: z.object({
    horizonHours: z.coerce.number().min(1).max(168).optional().default(12),
    threshold: z.coerce.number().min(0.1).max(0.95).optional().default(0.5),
  }),
};

export type RunClustersDto = z.infer<typeof runClustersSchema.body>;
export type PropagateClusterDto = z.infer<typeof propagateClusterSchema.body>;
export type SmartAssignDto = z.infer<typeof smartAssignSchema.body>;
export type AtRiskQueryDto = z.infer<typeof atRiskQuerySchema.query>;
export type RescoreDto = z.infer<typeof rescoreSchema.body>;
export type CreateTriageRuleDto = z.infer<typeof createTriageRuleSchema.body>;
export type UpdateTriageRuleDto = z.infer<typeof updateTriageRuleSchema.body>;
export type SimulateRuleDto = z.infer<typeof simulateRuleSchema.body>;
export type EvaluateQueryDto = z.infer<typeof evaluateQuerySchema.query>;
