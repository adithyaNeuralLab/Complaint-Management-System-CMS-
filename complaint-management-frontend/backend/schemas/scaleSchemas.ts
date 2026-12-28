import { z } from "zod";

export const cursorComplaintsQuerySchema = z.object({
  cursor: z.string().trim().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: z.string().trim().max(40).optional(),
  priority: z.string().trim().max(20).optional(),
  category: z.string().trim().max(80).optional(),
  department: z.string().trim().max(120).optional(),
  campus_zone: z.string().trim().max(120).optional(),
  q: z.string().trim().max(200).optional(),
});

export const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  types: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  status: z.string().trim().max(40).optional(),
  priority: z.string().trim().max(20).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(15),
});

export const cacheInvalidateSchema = z.object({
  scope: z.enum(["all", "config", "kb", "analytics", "tenant"]).default("all"),
  tenantId: z.string().trim().max(64).optional(),
});

export const presignUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(3).max(120),
  prefix: z.string().trim().max(60).optional().default("evidence/"),
  expiresInSeconds: z.number().int().min(60).max(3600).optional().default(900),
});

export const objectUploadSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(3).max(120),
  contentBase64: z.string().min(4).max(10_000_000),
  prefix: z.string().trim().max(60).optional().default("evidence/"),
});

export const lifecycleRuleSchema = z.object({
  ruleId: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  prefix: z.string().trim().min(1).max(60),
  transitionToInfrequentDays: z.number().int().min(1).max(3650),
  archiveDays: z.number().int().min(1).max(3650),
  expireAfterDays: z.number().int().min(1).max(3650),
  enabled: z.boolean().optional().default(true),
});

export const lifecycleRunSchema = z.object({
  dryRun: z.boolean().optional().default(false),
  simulateAgeDays: z.number().int().min(0).max(5000).optional(),
});

export const onboardTenantSchema = z.object({
  tenantId: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(48)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(140),
  domains: z.array(z.string().trim().min(3).max(180)).min(1).max(10),
  branding: z
    .object({
      logoUrl: z.string().trim().max(300).optional(),
      primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
      accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
      portalTitle: z.string().trim().min(2).max(120).optional(),
      footerText: z.string().trim().max(200).optional(),
    })
    .optional(),
  config: z
    .object({
      slaHoursByPriority: z
        .object({
          High: z.number().int().min(1).max(720).default(24),
          Medium: z.number().int().min(1).max(720).default(72),
          Low: z.number().int().min(1).max(720).default(120),
        })
        .optional(),
      workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      holidays: z.array(z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
      allowExternalAi: z.boolean().optional(),
      retentionDays: z.number().int().min(30).max(3650).optional(),
    })
    .optional(),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().email(),
  adminPassword: z.string().min(8).max(128).optional().default("Password@123"),
});

export const updateTenantSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  domains: z.array(z.string().trim().min(3).max(180)).min(1).max(10).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  branding: z
    .object({
      logoUrl: z.string().trim().max(300).optional(),
      primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
      accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
      portalTitle: z.string().trim().min(2).max(120).optional(),
      footerText: z.string().trim().max(200).optional(),
    })
    .optional(),
  config: z
    .object({
      slaHoursByPriority: z
        .object({
          High: z.number().int().min(1).max(720),
          Medium: z.number().int().min(1).max(720),
          Low: z.number().int().min(1).max(720),
        })
        .optional(),
      workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      holidays: z.array(z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional(),
      allowExternalAi: z.boolean().optional(),
      retentionDays: z.number().int().min(30).max(3650).optional(),
    })
    .optional(),
});

export type CursorComplaintsQueryDto = z.infer<typeof cursorComplaintsQuerySchema>;
export type GlobalSearchQueryDto = z.infer<typeof globalSearchQuerySchema>;
export type CacheInvalidateDto = z.infer<typeof cacheInvalidateSchema>;
export type PresignUploadDto = z.infer<typeof presignUploadSchema>;
export type ObjectUploadDto = z.infer<typeof objectUploadSchema>;
export type LifecycleRuleDto = z.infer<typeof lifecycleRuleSchema>;
export type LifecycleRunDto = z.infer<typeof lifecycleRunSchema>;
export type OnboardTenantDto = z.infer<typeof onboardTenantSchema>;
export type UpdateTenantDto = z.infer<typeof updateTenantSchema>;
