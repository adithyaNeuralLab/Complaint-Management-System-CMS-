import express, { type Request, type Response } from "express";
import { StorageLifecycleRule, StorageObjectRecord, Tenant } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  cacheInvalidateSchema,
  cursorComplaintsQuerySchema,
  globalSearchQuerySchema,
  lifecycleRuleSchema,
  lifecycleRunSchema,
  objectUploadSchema,
  onboardTenantSchema,
  presignUploadSchema,
  updateTenantSchema,
  type CacheInvalidateDto,
  type CursorComplaintsQueryDto,
  type GlobalSearchQueryDto,
  type LifecycleRuleDto,
  type LifecycleRunDto,
  type ObjectUploadDto,
  type OnboardTenantDto,
  type PresignUploadDto,
  type UpdateTenantDto,
} from "../schemas/scaleSchemas";
import {
  generatePresignedObjectUrl,
  getActiveStorageConfig,
  getCacheStats,
  getIndexExplainPlans,
  getOrSetCache,
  getTenantBranding,
  invalidateCacheScope,
  onboardNewTenant,
  queryComplaintsWithCursor,
  readLocalPresignedObject,
  runGlobalTypoTolerantSearch,
  runStorageLifecycleSweep,
  tenantContextMiddleware,
  updateTenantConfig,
  uploadScannedObject,
  verifyLocalPresignedToken,
  type TenantScopedRequest,
} from "../services/scale";
import { AuthError } from "../utils/errors";
import { authenticateOptional, requireAuth, requireRoles } from "../utils/security";

const router = express.Router();

const ADMIN_ROLES = ["Administrator", "Super Administrator"];
const STAFF_ROLES = [
  "Department Coordinator",
  "Warden",
  "HOD",
  "Administrator",
  "Super Administrator",
];

function getBaseUrl(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

// ===============================
// 1. REDIS CACHE STATS & INVALIDATION RULES
// ===============================

router.get(
  "/cache/stats",
  requireAuth,
  requireRoles(...STAFF_ROLES),
  (_req: Request, res: Response) => {
    res.json({ cache: getCacheStats() });
  }
);

router.post(
  "/cache/invalidate",
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: cacheInvalidateSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CacheInvalidateDto;
    const removed = await invalidateCacheScope(body.scope, body.tenantId);
    res.json({ invalidated: removed, scope: body.scope, cache: getCacheStats() });
  }
);

// ===============================
// 2. CURSOR PAGINATION, MONGODB EXPLAIN() & TYPO-TOLERANT GLOBAL SEARCH
// ===============================

router.get(
  "/complaints/cursor",
  requireDatabase,
  authenticateOptional,
  tenantContextMiddleware,
  validate({ query: cursorComplaintsQuerySchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const q = req.query as unknown as CursorComplaintsQueryDto;
    const includeConfidential = Boolean(
      req.user && ["HOD", "Administrator", "Super Administrator"].includes(req.user.role)
    );
    const result = await queryComplaintsWithCursor({
      tenantId: req.tenantId || "default",
      cursor: q.cursor,
      limit: Number(q.limit) || 20,
      status: q.status,
      priority: q.priority,
      category: q.category,
      department: q.department,
      campus_zone: q.campus_zone,
      q: q.q,
      includeConfidential,
      viewerEmail: req.user?.email,
    });
    res.json(result);
  }
);

router.get(
  "/search",
  requireDatabase,
  authenticateOptional,
  tenantContextMiddleware,
  validate({ query: globalSearchQuerySchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const q = req.query as unknown as GlobalSearchQueryDto;
    const types = q.types
      ? q.types
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;
    const includeConfidential = Boolean(
      req.user && ["HOD", "Administrator", "Super Administrator"].includes(req.user.role)
    );
    const result = await runGlobalTypoTolerantSearch({
      tenantId: req.tenantId || "default",
      q: q.q,
      types,
      category: q.category,
      status: q.status,
      priority: q.priority,
      limit: Number(q.limit) || 15,
      includeConfidential,
    });
    res.json(result);
  }
);

router.get(
  "/indexes/explain",
  requireDatabase,
  requireAuth,
  requireRoles(...STAFF_ROLES),
  tenantContextMiddleware,
  async (req: TenantScopedRequest, res: Response) => {
    const tenantId = req.tenantId || "default";
    const { data, cacheHit } = await getOrSetCache(`analytics:${tenantId}:explain`, 60, () =>
      getIndexExplainPlans(tenantId)
    );
    res.json({ ...data, cacheHit });
  }
);

// ===============================
// 3. OBJECT STORAGE ABSTRACTION, PRE-SIGNED URLS, CLAMAV & LIFECYCLE
// ===============================

router.get(
  "/storage/status",
  requireDatabase,
  requireAuth,
  tenantContextMiddleware,
  async (req: TenantScopedRequest, res: Response) => {
    const tenantId = req.tenantId || "default";
    const [objects, rules] = await Promise.all([
      StorageObjectRecord.find({ tenantId }).sort({ createdAtIso: -1 }).limit(30).lean(),
      StorageLifecycleRule.find({ tenantId }).sort({ ruleId: 1 }).lean(),
    ]);
    res.json({
      config: getActiveStorageConfig(),
      clamAvMode: process.env.CLAMAV_ENABLED === "true" ? "clamav-daemon" : "clamav-eicar-guard",
      objects,
      rules,
    });
  }
);

router.post(
  "/storage/presign-upload",
  requireDatabase,
  requireAuth,
  tenantContextMiddleware,
  validate({ body: presignUploadSchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const body = req.body as PresignUploadDto;
    const tenantId = req.tenantId || "default";
    const safePrefix = (body.prefix || "evidence/").replace(/[^a-zA-Z0-9/_-]/g, "");
    const normalizedPrefix = safePrefix.endsWith("/") ? safePrefix : `${safePrefix}/`;
    const objectKey = `${tenantId}/${normalizedPrefix}${Date.now()}-${body.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

    const presigned = generatePresignedObjectUrl({
      objectKey,
      action: "put",
      expiresInSeconds: body.expiresInSeconds,
      baseUrl: getBaseUrl(req),
    });
    res.json({ objectKey, ...presigned });
  }
);

router.post(
  "/storage/upload",
  requireDatabase,
  requireAuth,
  tenantContextMiddleware,
  validate({ body: objectUploadSchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const body = req.body as ObjectUploadDto;
    const buffer = Buffer.from(body.contentBase64, "base64");
    const result = await uploadScannedObject({
      tenantId: req.tenantId || "default",
      filename: body.filename,
      mimeType: body.mimeType,
      buffer,
      prefix: body.prefix,
      uploadedBy: req.user!.email,
      baseUrl: getBaseUrl(req),
    });
    res.status(201).json(result);
  }
);

router.get("/storage/presigned/{*objectKey}", requireDatabase, async (req: Request, res: Response) => {
  const rawParam = req.params.objectKey;
  const objectKey = Array.isArray(rawParam) ? rawParam.join("/") : String(rawParam || "");
  const expires = Number(req.query.expires || 0);
  const sig = String(req.query.sig || "");
  if (!verifyLocalPresignedToken(objectKey, "get", expires, sig)) {
    throw new AuthError("Invalid or expired pre-signed storage URL");
  }
  const { buffer, mimeType } = await readLocalPresignedObject(objectKey);
  res.setHeader("Content-Type", mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(200).send(buffer);
});

router.post(
  "/storage/lifecycle/rules",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  tenantContextMiddleware,
  validate({ body: lifecycleRuleSchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const body = req.body as LifecycleRuleDto;
    const rule = await StorageLifecycleRule.findOneAndUpdate(
      { ruleId: body.ruleId },
      { $set: { ...body, tenantId: req.tenantId || "default" } },
      { upsert: true, new: true }
    ).lean();
    res.status(201).json({ rule });
  }
);

router.post(
  "/storage/lifecycle/run",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  tenantContextMiddleware,
  validate({ body: lifecycleRunSchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const body = req.body as LifecycleRunDto;
    const report = await runStorageLifecycleSweep({
      tenantId: req.tenantId || "default",
      dryRun: body.dryRun,
      simulateAgeDays: body.simulateAgeDays,
    });
    res.json(report);
  }
);

// ===============================
// 4. TRUE MULTI-TENANT BRANDING, ISOLATION & SUPER-ADMIN ONBOARDING WIZARD
// ===============================

router.get("/tenants/branding", requireDatabase, async (req: Request, res: Response) => {
  const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : undefined;
  const domain = typeof req.query.domain === "string" ? req.query.domain : req.get("host");
  const { tenant, cacheHit } = await getTenantBranding({ tenantId, host: domain });
  res.json({
    tenantId: tenant.tenantId,
    name: tenant.name,
    domains: tenant.domains,
    branding: tenant.branding,
    config: {
      slaHoursByPriority: tenant.config.slaHoursByPriority,
      workingDays: tenant.config.workingDays,
      holidays: tenant.config.holidays,
    },
    cacheHit,
  });
});

router.get(
  "/tenants",
  requireDatabase,
  requireAuth,
  requireRoles("Super Administrator"),
  async (_req: Request, res: Response) => {
    const tenants = await Tenant.find({}).sort({ createdAtIso: -1 }).lean();
    res.json({ tenants });
  }
);

router.post(
  "/tenants/onboard",
  requireDatabase,
  requireAuth,
  requireRoles("Super Administrator"),
  validate({ body: onboardTenantSchema }),
  async (req: TenantScopedRequest, res: Response) => {
    const body = req.body as OnboardTenantDto;
    const result = await onboardNewTenant({
      ...body,
      createdBy: req.user!.email,
    });
    res.status(201).json(result);
  }
);

router.patch(
  "/tenants/:tenantId",
  requireDatabase,
  requireAuth,
  requireRoles("Super Administrator"),
  validate({ body: updateTenantSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateTenantDto;
    const tenant = await updateTenantConfig(String(req.params.tenantId), body);
    res.json({ tenant });
  }
);

export default router;
