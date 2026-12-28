import type { NextFunction, Request, Response } from "express";
import { KnowledgeArticle, StorageLifecycleRule, SystemConfig, Tenant, User } from "../../models";
import type { ITenant } from "../../models/scaleTenantModels";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors";
import { hashPassword, type AuthenticatedRequest } from "../../utils/security";
import { nowIso } from "../complaintHelpers";
import { getOrSetCache, invalidateCacheScope } from "./cacheAndRateLimitService";

export interface TenantScopedRequest extends AuthenticatedRequest {
  tenantId?: string;
}

export const DEFAULT_TENANT_SEED: Partial<ITenant> = {
  tenantId: "default",
  name: "Main Campus University (Default Tenant)",
  domains: ["localhost", "127.0.0.1", "cms.campus.edu"],
  status: "active",
  branding: {
    logoUrl: "/favicon.svg",
    primaryColor: "#1d4ed8",
    accentColor: "#0ea5e9",
    portalTitle: "Smart Campus CMS",
    footerText: "Main Campus Governance & Student Support",
  },
  config: {
    slaHoursByPriority: { High: 24, Medium: 72, Low: 120 },
    workingDays: [1, 2, 3, 4, 5, 6],
    holidays: ["2026-01-26", "2026-08-15", "2026-10-02"],
    allowExternalAi: false,
    retentionDays: 365,
  },
  limits: {
    maxUsers: 25_000,
    maxStorageGb: 250,
  },
  adminEmail: "superadmin@campus.edu",
  createdBy: "System",
};

/**
 * Resolves the active tenant for a request with strict isolation:
 * - Authenticated non-Super-Admin users are ALWAYS locked to their JWT `tenantId` (prevents header spoofing).
 * - Super Administrators may inspect another tenant via `X-Tenant-Id`.
 * - Unauthenticated requests resolve via `X-Tenant-Id` header or custom domain mapping, falling back to `"default"`.
 */
export function resolveEffectiveTenantId(req: TenantScopedRequest): string {
  const headerTenant = String(req.headers["x-tenant-id"] || "")
    .trim()
    .toLowerCase();

  if (req.user) {
    const userTenant = String((req.user as { tenantId?: string }).tenantId || "default").toLowerCase();
    if (req.user.role === "Super Administrator" && headerTenant && /^[a-z0-9-]+$/.test(headerTenant)) {
      return headerTenant;
    }
    if (headerTenant && headerTenant !== userTenant) {
      throw new ForbiddenError(
        `Cross-tenant access denied: account belongs to tenant '${userTenant}'`
      );
    }
    return userTenant;
  }

  if (headerTenant && /^[a-z0-9-]+$/.test(headerTenant)) {
    return headerTenant;
  }
  return "default";
}

export function tenantContextMiddleware(
  req: TenantScopedRequest,
  res: Response,
  next: NextFunction
): void {
  try {
    const tenantId = resolveEffectiveTenantId(req);
    req.tenantId = tenantId;
    res.setHeader("X-Tenant-Id", tenantId);
    next();
  } catch (err) {
    next(err);
  }
}

export async function getTenantBranding(identifier: { tenantId?: string; host?: string }) {
  const cleanHost = String(identifier.host || "")
    .split(":")[0]
    .trim()
    .toLowerCase();
  const key = identifier.tenantId
    ? `tenant:${identifier.tenantId}`
    : `tenant:host:${cleanHost || "default"}`;

  const { data, cacheHit } = await getOrSetCache(key, 120, async () => {
    let tenant = identifier.tenantId
      ? await Tenant.findOne({ tenantId: identifier.tenantId.toLowerCase() }).lean()
      : null;

    if (!tenant && cleanHost) {
      tenant = await Tenant.findOne({ domains: cleanHost }).lean();
    }
    if (!tenant) {
      tenant = await Tenant.findOne({ tenantId: "default" }).lean();
    }
    return tenant || (DEFAULT_TENANT_SEED as ITenant);
  });

  return { tenant: data, cacheHit };
}

export async function onboardNewTenant(input: {
  tenantId: string;
  name: string;
  domains: string[];
  branding?: Partial<ITenant["branding"]>;
  config?: {
    slaHoursByPriority?: { High: number; Medium: number; Low: number };
    workingDays?: number[];
    holidays?: string[];
    allowExternalAi?: boolean;
    retentionDays?: number;
  };
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  createdBy: string;
}) {
  const tenantId = input.tenantId.trim().toLowerCase();
  const exists = await Tenant.findOne({ tenantId }).lean();
  if (exists) throw new ConflictError(`Tenant '${tenantId}' already exists`);

  const adminEmail = input.adminEmail.trim().toLowerCase();
  const existingAdmin = await User.findOne({ email: adminEmail }).lean();
  if (existingAdmin) {
    throw new ConflictError(`Admin email '${adminEmail}' is already registered`);
  }

  const normalizedDomains = Array.from(
    new Set(input.domains.map((d) => d.trim().toLowerCase()).filter(Boolean))
  );

  const sla = input.config?.slaHoursByPriority || { High: 24, Medium: 72, Low: 120 };
  const tenant = await Tenant.create({
    tenantId,
    name: input.name,
    domains: normalizedDomains,
    status: "active",
    branding: {
      logoUrl: input.branding?.logoUrl || "/favicon.svg",
      primaryColor: input.branding?.primaryColor || "#1d4ed8",
      accentColor: input.branding?.accentColor || "#0ea5e9",
      portalTitle: input.branding?.portalTitle || input.name,
      footerText: input.branding?.footerText || `${input.name} Grievance Portal`,
    },
    config: {
      slaHoursByPriority: sla,
      workingDays: input.config?.workingDays || [1, 2, 3, 4, 5, 6],
      holidays: input.config?.holidays || [],
      allowExternalAi: Boolean(input.config?.allowExternalAi),
      retentionDays: input.config?.retentionDays || 365,
    },
    adminEmail,
    createdBy: input.createdBy,
    createdAtIso: nowIso(),
  });

  // Provision initial Tenant Admin user, per-tenant SystemConfig, starter KB & default lifecycle rule
  const [adminUser] = await Promise.all([
    User.create({
      tenantId,
      name: input.adminName,
      email: adminEmail,
      passwordHash: hashPassword(input.adminPassword),
      role: "Administrator",
      department: "Administration",
      campusId: tenantId.toUpperCase(),
      studentOrStaffId: `ADM-${tenantId.toUpperCase().slice(0, 6)}-01`,
      isAvailable: true,
    }),
    SystemConfig.create({
      key: `tenant:${tenantId}`,
      tenantId,
      slaHoursByPriority: sla,
      workingDays: (input.config?.workingDays || [1, 2, 3, 4, 5, 6]).map(
        (d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d] || "Mon"
      ),
      holidays: input.config?.holidays || [],
      aiSettings: {
        allowExternalAi: Boolean(input.config?.allowExternalAi),
        piiMaskingEnabled: true,
        ragEnabled: true,
      },
    }),
    KnowledgeArticle.create({
      tenantId,
      title: `Welcome to ${input.name} Support Portal`,
      category: "Administration",
      tags: ["onboarding", tenantId, "sla"],
      summary: `Official grievance redressal guide and SLA policy for ${input.name}.`,
      steps: [
        "Sign in with your institutional account to submit and track complaints.",
        `High-priority SLA: ${sla.High}h · Medium: ${sla.Medium}h · Low: ${sla.Low}h.`,
      ],
    }),
    StorageLifecycleRule.create({
      ruleId: `LIFE-${tenantId.toUpperCase()}-365`,
      tenantId,
      name: `${input.name} Evidence Lifecycle`,
      prefix: "evidence/",
      transitionToInfrequentDays: 30,
      archiveDays: 90,
      expireAfterDays: input.config?.retentionDays || 365,
      enabled: true,
    }),
  ]);

  await invalidateCacheScope("tenant", tenantId);

  return {
    tenant: tenant.toObject(),
    adminUser: {
      id: String(adminUser._id),
      name: adminUser.name,
      email: adminUser.email,
      role: adminUser.role,
      tenantId,
    },
  };
}

export async function updateTenantConfig(
  tenantId: string,
  patch: {
    name?: string;
    domains?: string[];
    status?: "active" | "suspended";
    branding?: Partial<ITenant["branding"]>;
    config?: Partial<ITenant["config"]>;
  }
) {
  const tenant = await Tenant.findOne({ tenantId: tenantId.toLowerCase() });
  if (!tenant) throw new NotFoundError(`Tenant '${tenantId}' not found`);

  if (patch.name) tenant.name = patch.name;
  if (patch.domains) {
    tenant.domains = Array.from(new Set(patch.domains.map((d) => d.trim().toLowerCase())));
  }
  if (patch.status) tenant.status = patch.status;
  if (patch.branding) {
    tenant.branding = { ...tenant.branding, ...patch.branding };
  }
  if (patch.config) {
    tenant.config = {
      ...tenant.config,
      ...patch.config,
      slaHoursByPriority: patch.config.slaHoursByPriority
        ? { ...tenant.config.slaHoursByPriority, ...patch.config.slaHoursByPriority }
        : tenant.config.slaHoursByPriority,
    };
  }
  await tenant.save();

  await invalidateCacheScope("tenant", tenant.tenantId);
  return tenant.toObject();
}
