import express, { type Request, type Response } from "express";
import { FeatureFlag } from "../models";
import { requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  updateFeatureFlagSchema,
  upsertFeatureFlagSchema,
  type UpdateFeatureFlagDto,
  type UpsertFeatureFlagDto,
} from "../schemas/releaseSchemas";
import {
  WHATS_NEW_V5_RELEASE,
  listAndEvaluateFeatureFlags,
  updateFeatureFlagByKey,
} from "../services/release";
import { nowIso } from "../services/complaintHelpers";
import { getObservabilityStatus } from "../utils/observability";
import { NotFoundError } from "../utils/errors";
import {
  authenticateOptional,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from "../utils/security";

const router = express.Router();
const ADMIN_ROLES = ["Administrator", "Super Administrator"];

router.get("/whats-new", (_req: Request, res: Response) => {
  res.json(WHATS_NEW_V5_RELEASE);
});

router.get(
  "/observability/status",
  requireAuth,
  requireRoles("Department Coordinator", "HOD", ...ADMIN_ROLES),
  (_req: Request, res: Response) => {
    res.json(getObservabilityStatus());
  }
);

router.get(
  "/flags",
  requireDatabase,
  authenticateOptional,
  async (req: AuthenticatedRequest, res: Response) => {
    const result = await listAndEvaluateFeatureFlags({
      userEmail: req.user?.email,
      role: req.user?.role,
      tenantId: req.user?.tenantId || "default",
    });
    res.json(result);
  }
);

router.post(
  "/flags",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: upsertFeatureFlagSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as UpsertFeatureFlagDto;
    const flag = await FeatureFlag.findOneAndUpdate(
      { key: body.key },
      { $set: { ...body, updatedBy: req.user!.email, updatedAtIso: nowIso() } },
      { upsert: true, new: true }
    ).lean();
    res.status(201).json({ flag });
  }
);

router.put(
  "/flags/:key",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  validate({ body: updateFeatureFlagSchema }),
  async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as UpdateFeatureFlagDto;
    const flag = await updateFeatureFlagByKey(String(req.params.key), body, req.user!.email);
    res.json({ flag });
  }
);

router.delete(
  "/flags/:key",
  requireDatabase,
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  async (req: Request, res: Response) => {
    const key = String(req.params.key).toLowerCase();
    const deleted = await FeatureFlag.findOneAndDelete({ key }).lean();
    if (!deleted) throw new NotFoundError(`Feature flag '${key}' not found`);
    res.json({ deleted: key });
  }
);

export default router;
