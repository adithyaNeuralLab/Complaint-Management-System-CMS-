import { z } from "zod";
import { ALL_PERMISSION_KEYS } from "../services/security";

export const webauthnRegisterOptionsSchema = z.object({
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
});

export const webauthnRegisterVerifySchema = z.object({
  challengeToken: z.string().min(10),
  credentialId: z.string().trim().min(4).max(256),
  publicKeyPem: z.string().min(40).max(4096),
  algorithm: z.enum(["ES256", "RS256"]).default("ES256"),
  clientDataJSON: z.string().min(10).max(4096),
  deviceName: z.string().trim().min(1).max(100).default("Platform Passkey"),
  authenticatorType: z.enum(["platform", "cross-platform"]).default("platform"),
  transports: z.array(z.string().trim().max(32)).max(6).default(["internal"]),
});

export const webauthnLoginOptionsSchema = z.object({
  email: z.string().trim().email().optional(),
});

export const webauthnLoginVerifySchema = z.object({
  challengeToken: z.string().min(10),
  credentialId: z.string().trim().min(4).max(256),
  clientDataJSON: z.string().min(10).max(4096),
  authenticatorData: z.string().min(20).max(4096),
  signature: z.string().min(20).max(4096),
});

export const webauthnCredentialParamsSchema = z.object({
  credentialId: z.string().trim().min(4).max(256),
});

const validPermissionKey = z
  .string()
  .refine((k) => ALL_PERMISSION_KEYS.includes(k), "Unknown permission key");

export const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(""),
  permissions: z.array(validPermissionKey).default([]),
});

export const updateRoleSchema = z.object({
  description: z.string().trim().max(300).optional(),
  permissions: z.array(validPermissionKey),
});

export const roleNameParamsSchema = z.object({
  roleName: z.string().trim().min(2).max(60),
});

export const rotateEncryptionKeySchema = z.object({
  newKeyId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{2,32}$/, "Key ID must be 2–32 alphanumeric/dash/underscore characters"),
  newKeyMaterial: z.string().min(16).max(256).optional(),
});

export const verifyCaptchaSchema = z.object({
  turnstileToken: z.string().trim().max(2048).optional(),
  captchaToken: z.string().trim().max(2048).optional(),
  captchaAnswer: z.union([z.number(), z.string()]).optional(),
});

export const passwordBreachCheckSchema = z.object({
  password: z.string().min(1).max(256),
});

export const updateSecuritySettingsSchema = z.object({
  captchaOnPublicForms: z.boolean().optional(),
  turnstileSiteKey: z.string().trim().max(200).optional(),
  ipAllowList: z.array(z.string().trim().max(64)).max(100).optional(),
  ipDenyList: z.array(z.string().trim().max(64)).max(100).optional(),
  blockBreachedPasswords: z.boolean().optional(),
  impossibleTravelKmh: z.number().min(100).max(5000).optional(),
  cspReportOnly: z.boolean().optional(),
});

export const recordConsentSchema = z.object({
  purpose: z.enum([
    "grievance_processing",
    "notifications",
    "ai_assistance",
    "analytics_anonymized",
    "parent_portal",
    "marketing_notices",
  ]),
  granted: z.boolean(),
  version: z.string().trim().max(32).default("2026.1"),
});

export const createErasureRequestSchema = z.object({
  reason: z.string().trim().min(5, "Please provide a brief reason").max(500),
});

export const erasureRequestParamsSchema = z.object({
  requestId: z.string().trim().min(4).max(40),
});

export const reviewErasureRequestSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reviewNote: z.string().trim().max(400).default(""),
});

export const updateRetentionSettingsSchema = z.object({
  retentionDaysResolved: z.number().int().min(30).max(3650).optional(),
  retentionDaysAuditLogs: z.number().int().min(90).max(3650).optional(),
  retentionDaysNotifications: z.number().int().min(7).max(1825).optional(),
  autoPurgeEnabled: z.boolean().optional(),
  dpoEmail: z.string().trim().email().optional(),
});

export const runRetentionPurgeSchema = z.object({
  dryRun: z.boolean().default(true),
  retentionDaysResolvedOverride: z.number().int().min(0).max(3650).optional(),
  retentionDaysNotificationsOverride: z.number().int().min(0).max(3650).optional(),
});

export type WebAuthnRegisterOptionsDto = z.infer<typeof webauthnRegisterOptionsSchema>;
export type WebAuthnRegisterVerifyDto = z.infer<typeof webauthnRegisterVerifySchema>;
export type WebAuthnLoginOptionsDto = z.infer<typeof webauthnLoginOptionsSchema>;
export type WebAuthnLoginVerifyDto = z.infer<typeof webauthnLoginVerifySchema>;
export type CreateRoleDto = z.infer<typeof createRoleSchema>;
export type UpdateRoleDto = z.infer<typeof updateRoleSchema>;
export type RotateEncryptionKeyDto = z.infer<typeof rotateEncryptionKeySchema>;
export type VerifyCaptchaDto = z.infer<typeof verifyCaptchaSchema>;
export type PasswordBreachCheckDto = z.infer<typeof passwordBreachCheckSchema>;
export type UpdateSecuritySettingsDto = z.infer<typeof updateSecuritySettingsSchema>;
export type RecordConsentDto = z.infer<typeof recordConsentSchema>;
export type CreateErasureRequestDto = z.infer<typeof createErasureRequestSchema>;
export type ReviewErasureRequestDto = z.infer<typeof reviewErasureRequestSchema>;
export type UpdateRetentionSettingsDto = z.infer<typeof updateRetentionSettingsSchema>;
export type RunRetentionPurgeDto = z.infer<typeof runRetentionPurgeSchema>;
