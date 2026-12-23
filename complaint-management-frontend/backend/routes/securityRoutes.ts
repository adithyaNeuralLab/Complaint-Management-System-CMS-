import crypto from "crypto";
import express, { type Request, type Response } from "express";
import { AuditLog, Complaint, RoleDefinition, SystemConfig, User } from "../models";
import { getSystemConfig, requireDatabase } from "../config/db";
import { validate } from "../middleware/validate";
import {
  createRoleSchema,
  passwordBreachCheckSchema,
  roleNameParamsSchema,
  rotateEncryptionKeySchema,
  updateRoleSchema,
  updateSecuritySettingsSchema,
  verifyCaptchaSchema,
  webauthnCredentialParamsSchema,
  webauthnLoginOptionsSchema,
  webauthnLoginVerifySchema,
  webauthnRegisterOptionsSchema,
  webauthnRegisterVerifySchema,
  type CreateRoleDto,
  type PasswordBreachCheckDto,
  type RotateEncryptionKeyDto,
  type UpdateRoleDto,
  type UpdateSecuritySettingsDto,
  type VerifyCaptchaDto,
  type WebAuthnLoginOptionsDto,
  type WebAuthnLoginVerifyDto,
  type WebAuthnRegisterOptionsDto,
  type WebAuthnRegisterVerifyDto,
} from "../schemas/securityPrivacySchemas";
import { generateCaptchaChallenge } from "../services/feedback/anonymousService";
import {
  backfillAuditLogChain,
  checkPasswordBreachKAnonymity,
  createAuthenticationOptions,
  createRegistrationOptions,
  ensureDefaultRolesMigrated,
  evaluateImpossibleTravel,
  extractClientIp,
  extractGeoFromRequest,
  getEffectivePermissions,
  getSecurityHeadersReview,
  listEncryptionKeyMetadata,
  PERMISSIONS_CATALOG,
  recordCspViolation,
  requirePermission,
  rotateEncryptedRecords,
  verifyAuditLogIntegrity,
  verifyAuthenticationAssertion,
  verifyPublicFormChallenge,
  verifyRegistrationResponse,
} from "../services/security";
import { AuthError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../utils/errors";
import {
  requireAuth,
  requireRoles,
  signAccessToken,
  signRefreshToken,
} from "../utils/security";

const router = express.Router();

// ===============================
// 1. WEBAUTHN / PASSKEYS (PASSWORDLESS + 2FA + CREDENTIAL MANAGEMENT)
// ===============================

router.get("/webauthn/credentials", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const user = await User.findById(req.user!.sub, { passkeys: 1 }).lean();
  if (!user) throw new NotFoundError("User not found");
  const credentials = (user.passkeys || []).map((p) => ({
    credentialId: p.credentialId,
    algorithm: p.algorithm,
    counter: p.counter,
    deviceName: p.deviceName,
    authenticatorType: p.authenticatorType,
    transports: p.transports,
    createdAt: p.createdAt,
    lastUsedAt: p.lastUsedAt,
  }));
  res.json({ credentials });
});

router.post(
  "/webauthn/register/options",
  requireDatabase,
  requireAuth,
  validate({ body: webauthnRegisterOptionsSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as WebAuthnRegisterOptionsDto;
    const user = await User.findById(req.user!.sub);
    if (!user) throw new NotFoundError("User not found");

    const options = createRegistrationOptions({
      userId: String(user._id),
      email: user.email,
      name: user.name,
      existingCredentialIds: (user.passkeys || []).map((p) => p.credentialId),
      authenticatorAttachment: body.authenticatorAttachment,
    });
    res.json(options);
  }
);

router.post(
  "/webauthn/register/verify",
  requireDatabase,
  requireAuth,
  validate({ body: webauthnRegisterVerifySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as WebAuthnRegisterVerifyDto;
    const user = await User.findById(req.user!.sub);
    if (!user) throw new NotFoundError("User not found");

    if ((user.passkeys || []).some((p) => p.credentialId === body.credentialId)) {
      throw new ConflictError("This passkey credential is already registered");
    }

    const credential = verifyRegistrationResponse({
      challengeToken: body.challengeToken,
      userId: String(user._id),
      credentialId: body.credentialId,
      publicKeyPem: body.publicKeyPem,
      algorithm: body.algorithm,
      clientDataJSON: body.clientDataJSON,
      deviceName: body.deviceName,
      authenticatorType: body.authenticatorType,
      transports: body.transports,
    });

    user.passkeys = [...(user.passkeys || []), credential];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "PASSKEY_REGISTERED",
      targetType: "User",
      targetId: String(user._id),
      details: `Registered ${credential.authenticatorType} passkey '${credential.deviceName}' (${credential.credentialId.slice(0, 12)})`,
      ip: extractClientIp(req),
    });

    res.status(201).json({
      credential: {
        credentialId: credential.credentialId,
        deviceName: credential.deviceName,
        authenticatorType: credential.authenticatorType,
        algorithm: credential.algorithm,
        createdAt: credential.createdAt,
      },
    });
  }
);

router.delete(
  "/webauthn/credentials/:credentialId",
  requireDatabase,
  requireAuth,
  validate({ params: webauthnCredentialParamsSchema }),
  async (req: Request, res: Response) => {
    const { credentialId } = req.params as { credentialId: string };
    const user = await User.findById(req.user!.sub);
    if (!user) throw new NotFoundError("User not found");

    const before = (user.passkeys || []).length;
    user.passkeys = (user.passkeys || []).filter((p) => p.credentialId !== credentialId);
    if (user.passkeys.length === before) {
      throw new NotFoundError("Passkey credential not found");
    }
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "PASSKEY_REMOVED",
      targetType: "User",
      targetId: String(user._id),
      details: `Removed passkey credential ${credentialId.slice(0, 12)}`,
      ip: extractClientIp(req),
    });

    res.json({ deleted: true, credentialId });
  }
);

router.post(
  "/webauthn/login/options",
  requireDatabase,
  validate({ body: webauthnLoginOptionsSchema }),
  async (req: Request, res: Response) => {
    const { email } = req.body as WebAuthnLoginOptionsDto;
    let allowCredentials: Array<{ credentialId: string; transports?: string[] }> = [];
    let userId: string | undefined;

    if (email) {
      const user = await User.findOne({ email: email.toLowerCase() }).lean();
      if (user?.passkeys?.length) {
        userId = String(user._id);
        allowCredentials = user.passkeys.map((p) => ({
          credentialId: p.credentialId,
          transports: p.transports,
        }));
      }
    }

    const options = createAuthenticationOptions({
      purpose: "login",
      email,
      userId,
      allowCredentials,
    });
    res.json(options);
  }
);

router.post(
  "/webauthn/login/verify",
  requireDatabase,
  validate({ body: webauthnLoginVerifySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as WebAuthnLoginVerifyDto;
    const user = await User.findOne({ "passkeys.credentialId": body.credentialId });
    if (!user) throw new AuthError("Unknown passkey credential");

    const cred = (user.passkeys || []).find((p) => p.credentialId === body.credentialId);
    if (!cred) throw new AuthError("Unknown passkey credential");

    const { newCounter } = verifyAuthenticationAssertion({
      challengeToken: body.challengeToken,
      expectedPurpose: "login",
      credential: cred,
      clientDataJSON: body.clientDataJSON,
      authenticatorData: body.authenticatorData,
      signature: body.signature,
    });

    cred.counter = newCounter;
    cred.lastUsedAt = new Date().toISOString();

    const cfg = await getSystemConfig().catch(() => null);
    const currentGeo = extractGeoFromRequest(req);
    const travel = evaluateImpossibleTravel(
      user.lastLoginGeo,
      currentGeo,
      cfg?.securitySettings?.impossibleTravelKmh ?? 900
    );
    if (currentGeo) user.lastLoginGeo = currentGeo;

    const sessionId = `SES-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const now = new Date().toISOString();
    user.activeSessions = [
      ...(user.activeSessions || []).slice(-5),
      {
        sessionId,
        device: `Passkey (${cred.deviceName})`,
        ip: extractClientIp(req),
        userAgent: String(req.headers["user-agent"] || "WebAuthn Client").slice(0, 140),
        loginAt: now,
        lastActiveAt: now,
        suspicious: travel.alert,
      },
    ];

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), refreshToken];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: travel.alert ? "IMPOSSIBLE_TRAVEL_ALERT" : "PASSKEY_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: travel.alert
        ? `${travel.summary} (Passkey ${cred.deviceName})`
        : `Passwordless WebAuthn sign-in via ${cred.deviceName} (${sessionId})`,
      ip: extractClientIp(req),
    });

    res.json({
      accessToken,
      refreshToken,
      sessionId,
      authMethod: "webauthn",
      impossibleTravelAlert: travel.alert ? travel : null,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        campusId: user.campusId || "MAIN-BLR",
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        passkeyCount: (user.passkeys || []).length,
      },
    });
  }
);

router.post(
  "/webauthn/2fa/options",
  requireDatabase,
  validate({ body: webauthnLoginOptionsSchema }),
  async (req: Request, res: Response) => {
    const { email } = req.body as WebAuthnLoginOptionsDto;
    if (!email) throw new ValidationError("Email is required for passkey 2FA challenge");
    const user = await User.findOne({ email: email.toLowerCase() }).lean();
    if (!user || !user.passkeys?.length) {
      throw new NotFoundError("No passkeys registered for this account");
    }

    const options = createAuthenticationOptions({
      purpose: "2fa",
      email: user.email,
      userId: String(user._id),
      allowCredentials: user.passkeys.map((p) => ({
        credentialId: p.credentialId,
        transports: p.transports,
      })),
    });
    res.json(options);
  }
);

router.post(
  "/webauthn/2fa/verify",
  requireDatabase,
  validate({ body: webauthnLoginVerifySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as WebAuthnLoginVerifyDto;
    const user = await User.findOne({ "passkeys.credentialId": body.credentialId });
    if (!user) throw new AuthError("Unknown passkey credential");
    const cred = (user.passkeys || []).find((p) => p.credentialId === body.credentialId);
    if (!cred) throw new AuthError("Unknown passkey credential");

    const { newCounter } = verifyAuthenticationAssertion({
      challengeToken: body.challengeToken,
      expectedPurpose: "2fa",
      credential: cred,
      clientDataJSON: body.clientDataJSON,
      authenticatorData: body.authenticatorData,
      signature: body.signature,
    });
    cred.counter = newCounter;
    cred.lastUsedAt = new Date().toISOString();
    await user.save();

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    res.json({
      verified2fa: true,
      method: "webauthn",
      accessToken,
      refreshToken,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
      },
    });
  }
);

// ===============================
// 2. FINE-GRAINED PERMISSION MATRIX & CUSTOM ROLES
// ===============================

router.get("/rbac/permissions", (_req: Request, res: Response) => {
  res.json({ permissions: PERMISSIONS_CATALOG });
});

router.get("/rbac/my-permissions", requireDatabase, requireAuth, async (req: Request, res: Response) => {
  const permissions = await getEffectivePermissions(req.user!.role);
  res.json({ role: req.user!.role, permissions });
});

router.get(
  "/rbac/roles",
  requireDatabase,
  requireAuth,
  requireRoles("HOD", "Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    await ensureDefaultRolesMigrated();
    const roles = await RoleDefinition.find({}).sort({ isSystem: -1, name: 1 }).lean();
    res.json({ roles, catalog: PERMISSIONS_CATALOG });
  }
);

router.post(
  "/rbac/migrate",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  async (req: Request, res: Response) => {
    const summary = await ensureDefaultRolesMigrated();
    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "RBAC_ROLES_MIGRATED",
      targetType: "RoleDefinition",
      targetId: "default-7-roles",
      details: `Ensured ${summary.total} roles in fine-grained permission matrix (${summary.created} newly migrated).`,
      ip: extractClientIp(req),
    });
    res.json(summary);
  }
);

router.post(
  "/rbac/roles",
  requireDatabase,
  requireAuth,
  requirePermission("security.manage_rbac"),
  validate({ body: createRoleSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as CreateRoleDto;
    const exists = await RoleDefinition.findOne({ name: body.name }).lean();
    if (exists) {
      throw new ConflictError(`Role '${body.name}' already exists`);
    }

    const created = await RoleDefinition.create({
      name: body.name,
      description: body.description,
      isSystem: false,
      permissions: Array.from(new Set(body.permissions)),
      updatedBy: req.user!.email,
    });

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "RBAC_ROLE_CREATED",
      targetType: "RoleDefinition",
      targetId: created.name,
      details: `Created custom role '${created.name}' with ${created.permissions.length} permissions`,
      ip: extractClientIp(req),
    });

    res.status(201).json({ role: created });
  }
);

router.put(
  "/rbac/roles/:roleName",
  requireDatabase,
  requireAuth,
  requirePermission("security.manage_rbac"),
  validate({ params: roleNameParamsSchema, body: updateRoleSchema }),
  async (req: Request, res: Response) => {
    const { roleName } = req.params as { roleName: string };
    const body = req.body as UpdateRoleDto;
    const roleDoc = await RoleDefinition.findOne({ name: roleName });
    if (!roleDoc) throw new NotFoundError(`Role '${roleName}' not found`);

    const uniquePerms = Array.from(new Set(body.permissions));
    if (roleDoc.name === "Super Administrator" && !uniquePerms.includes("security.manage_rbac")) {
      uniquePerms.push("security.manage_rbac");
    }

    roleDoc.permissions = uniquePerms;
    if (body.description !== undefined) roleDoc.description = body.description;
    roleDoc.updatedBy = req.user!.email;
    await roleDoc.save();

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "RBAC_ROLE_UPDATED",
      targetType: "RoleDefinition",
      targetId: roleDoc.name,
      details: `Updated permissions for role '${roleDoc.name}' (${roleDoc.permissions.length} active)`,
      ip: extractClientIp(req),
    });

    res.json({ role: roleDoc });
  }
);

router.delete(
  "/rbac/roles/:roleName",
  requireDatabase,
  requireAuth,
  requirePermission("security.manage_rbac"),
  validate({ params: roleNameParamsSchema }),
  async (req: Request, res: Response) => {
    const { roleName } = req.params as { roleName: string };
    const roleDoc = await RoleDefinition.findOne({ name: roleName });
    if (!roleDoc) throw new NotFoundError(`Role '${roleName}' not found`);
    if (roleDoc.isSystem) {
      throw new ForbiddenError("Built-in system roles cannot be deleted; edit their permissions instead");
    }

    await RoleDefinition.deleteOne({ name: roleName });
    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "RBAC_ROLE_DELETED",
      targetType: "RoleDefinition",
      targetId: roleName,
      details: `Deleted custom role '${roleName}'`,
      ip: extractClientIp(req),
    });

    res.json({ deleted: true, roleName });
  }
);

// ===============================
// 3. TAMPER-EVIDENT AUDIT HASH CHAIN
// ===============================

router.get(
  "/audit/verify",
  requireDatabase,
  requireAuth,
  requirePermission("audit.verify"),
  async (_req: Request, res: Response) => {
    const result = await verifyAuditLogIntegrity();
    res.json(result);
  }
);

router.post(
  "/audit/backfill",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const summary = await backfillAuditLogChain();
    res.json(summary);
  }
);

// ===============================
// 4. FIELD-LEVEL ENCRYPTION (AES-256-GCM) & KEY ROTATION
// ===============================

router.get(
  "/encryption/status",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const meta = listEncryptionKeyMetadata();
    const encryptedComplaintsCount = await Complaint.countDocuments({
      $or: [{ encrypted_fields: { $exists: true, $ne: [] } }, { description: /^enc:v1:/ }],
    });
    res.json({
      algorithm: "AES-256-GCM",
      envelopeFormat: "enc:v1:<keyId>:<ivB64>:<tagB64>:<cipherB64>",
      activeKeyId: meta.activeKeyId,
      availableKeyIds: meta.keyIds,
      encryptedComplaintsCount,
    });
  }
);

router.post(
  "/encryption/rotate",
  requireDatabase,
  requireAuth,
  requirePermission("security.rotate_keys"),
  validate({ body: rotateEncryptionKeySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as RotateEncryptionKeyDto;
    const summary = await rotateEncryptedRecords({
      newKeyId: body.newKeyId,
      newKeyMaterial: body.newKeyMaterial,
    });

    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "ENCRYPTION_KEY_ROTATED",
      targetType: "Keyring",
      targetId: summary.activeKeyId,
      details: `Rotated AES-256-GCM key ${summary.previousKeyId} → ${summary.activeKeyId} (${summary.rotatedComplaints} complaints, ${summary.rotatedUsers} users re-encrypted)`,
      ip: extractClientIp(req),
    });

    res.json(summary);
  }
);

// ===============================
// 5. SECURITY EXTRAS (CAPTCHA/TURNSTILE, BREACH CHECK, IP RULES, CSP REVIEW)
// ===============================

router.get("/captcha", async (_req: Request, res: Response) => {
  const cfg = await getSystemConfig().catch(() => null);
  const math = generateCaptchaChallenge();
  res.json({
    provider: process.env.TURNSTILE_SECRET_KEY ? "turnstile" : "math-captcha",
    turnstileSiteKey:
      process.env.TURNSTILE_SITE_KEY || cfg?.securitySettings?.turnstileSiteKey || "",
    enforcedOnPublicForms: Boolean(cfg?.securitySettings?.captchaOnPublicForms),
    question: math.question,
    challengeToken: math.challengeToken,
  });
});

router.post(
  "/captcha/verify",
  validate({ body: verifyCaptchaSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as VerifyCaptchaDto;
    const result = await verifyPublicFormChallenge({
      turnstileToken: body.turnstileToken,
      captchaToken: body.captchaToken,
      captchaAnswer: body.captchaAnswer,
      remoteIp: extractClientIp(req),
    });
    if (!result.ok) {
      throw new ValidationError(result.reason || "CAPTCHA verification failed");
    }
    res.json(result);
  }
);

router.post(
  "/password-breach-check",
  validate({ body: passwordBreachCheckSchema }),
  async (req: Request, res: Response) => {
    const { password } = req.body as PasswordBreachCheckDto;
    const result = await checkPasswordBreachKAnonymity(password);
    res.json(result);
  }
);

router.get(
  "/headers-review",
  requireDatabase,
  requireAuth,
  requireRoles("HOD", "Administrator", "Super Administrator"),
  async (_req: Request, res: Response) => {
    const review = await getSecurityHeadersReview();
    res.json(review);
  }
);

router.put(
  "/settings",
  requireDatabase,
  requireAuth,
  requireRoles("Administrator", "Super Administrator"),
  validate({ body: updateSecuritySettingsSchema }),
  async (req: Request, res: Response) => {
    const body = req.body as UpdateSecuritySettingsDto;
    const cfg = await getSystemConfig();
    const merged = {
      captchaOnPublicForms:
        body.captchaOnPublicForms ?? cfg.securitySettings?.captchaOnPublicForms ?? false,
      turnstileSiteKey: body.turnstileSiteKey ?? cfg.securitySettings?.turnstileSiteKey ?? "",
      ipAllowList: body.ipAllowList ?? cfg.securitySettings?.ipAllowList ?? [],
      ipDenyList: body.ipDenyList ?? cfg.securitySettings?.ipDenyList ?? [],
      blockBreachedPasswords:
        body.blockBreachedPasswords ?? cfg.securitySettings?.blockBreachedPasswords ?? false,
      impossibleTravelKmh:
        body.impossibleTravelKmh ?? cfg.securitySettings?.impossibleTravelKmh ?? 900,
      cspReportOnly: body.cspReportOnly ?? cfg.securitySettings?.cspReportOnly ?? false,
    };

    await SystemConfig.updateOne({ key: "default" }, { $set: { securitySettings: merged } });
    await AuditLog.create({
      actorId: req.user!.sub,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: "SECURITY_SETTINGS_UPDATED",
      targetType: "SystemConfig",
      targetId: "securitySettings",
      details: `Updated security settings (IP deny=${merged.ipDenyList.length}, allow=${merged.ipAllowList.length}, captcha=${merged.captchaOnPublicForms}, cspReportOnly=${merged.cspReportOnly})`,
      ip: extractClientIp(req),
    });

    res.json({ securitySettings: merged });
  }
);

router.post("/csp-report", (req: Request, res: Response) => {
  const recorded = recordCspViolation((req.body || {}) as Record<string, unknown>);
  res.status(202).json({ recorded });
});

export default router;
