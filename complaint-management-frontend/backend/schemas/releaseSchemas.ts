import { z } from "zod";

export const upsertFeatureFlagSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().default(""),
  enabled: z.boolean().default(true),
  rolloutPercent: z.number().int().min(0).max(100).optional().default(100),
  allowedRoles: z.array(z.string().trim()).max(20).optional().default([]),
  allowedTenants: z.array(z.string().trim().toLowerCase()).max(50).optional().default([]),
});

export const updateFeatureFlagSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  enabled: z.boolean().optional(),
  rolloutPercent: z.number().int().min(0).max(100).optional(),
  allowedRoles: z.array(z.string().trim()).max(20).optional(),
  allowedTenants: z.array(z.string().trim().toLowerCase()).max(50).optional(),
});

export type UpsertFeatureFlagDto = z.infer<typeof upsertFeatureFlagSchema>;
export type UpdateFeatureFlagDto = z.infer<typeof updateFeatureFlagSchema>;
