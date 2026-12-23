import crypto from "crypto";
import express, { type Request, type Response } from "express";
import { AuditLog, User, type IUser, type Role, type UserDocument } from "../models";
import { requireDatabase, getSystemConfig } from "../config/db";
import { validate } from "../middleware/validate";
import {
  registerSchema,
  loginSchema,
  ssoSchema,
  verify2faSchema,
  sessionParamsSchema,
  refreshSchema,
  logoutSchema,
  type RegisterDto,
  type LoginDto,
  type SsoDto,
  type Verify2faDto,
  type RefreshDto,
  type LogoutDto,
} from "../schemas/authSchemas";
import {
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  AccountLockedError,
} from "../utils/errors";
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  createRateLimiter,
  authenticateOptional,
  requireAuth,
  generateTotpSecret,
  verifyTotpCode,
  type RefreshTokenClaims,
} from "../utils/security";
import {
  checkPasswordBreachKAnonymity,
  evaluateImpossibleTravel,
  extractClientIp,
  extractGeoFromRequest,
  verifyPublicFormChallenge,
} from "../services/security";

function recordUserSession(user: UserDocument, req: Request): { sessionId: string; suspicious: boolean } {
  const ua = String(req.headers["user-agent"] || "Unknown Client").slice(0, 140);
  const ip = req.ip || "127.0.0.1";
  const isNewDevice = !(user.activeSessions || []).some((s) => s.userAgent === ua);
  const suspicious = Boolean(isNewDevice && (user.failedLoginAttempts || 0) >= 2);
  const sessionId = `SES-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const deviceLabel = /mobile|android|iphone/i.test(ua)
    ? "Mobile Device"
    : /edg/i.test(ua)
      ? "Microsoft Edge"
      : /chrome/i.test(ua)
        ? "Google Chrome"
        : /firefox/i.test(ua)
          ? "Mozilla Firefox"
          : "Desktop Client";

  user.activeSessions = [
    ...(user.activeSessions || []).slice(-5),
    { sessionId, device: deviceLabel, ip, userAgent: ua, loginAt: now, lastActiveAt: now, suspicious },
  ];
  return { sessionId, suspicious };
}

function serializeUserSummary(user: UserDocument | (IUser & { _id: unknown })) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    campusId: user.campusId || "MAIN-BLR",
    studentOrStaffId: user.studentOrStaffId,
    phone: user.phone,
    whatsapp: user.whatsapp,
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    passkeyCount: (user.passkeys || []).length,
    ssoProvider: user.ssoProvider || "local",
  };
}

const router = express.Router();

const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Math.max(1, Number(process.env.AUTH_RATE_LIMIT_MAX || 25)),
  message: "Too many login attempts. Please wait a minute and try again.",
});

router.get("/demo-accounts", requireDatabase, async (_req: Request, res: Response) => {
  const users = await User.find(
    {
      email: {
        $in: [
          "student@campus.edu",
          "faculty@campus.edu",
          "coord@campus.edu",
          "hod@campus.edu",
          "admin@campus.edu",
        ],
      },
    },
    { name: 1, email: 1, role: 1, department: 1, studentOrStaffId: 1 }
  ).lean();
  res.json(users);
});

router.post(
  "/register",
  authRateLimiter,
  requireDatabase,
  validate(registerSchema),
  async (req: Request, res: Response) => {
    const {
      name,
      email,
      password,
      role,
      department,
      studentOrStaffId,
      phone,
      whatsapp,
      turnstileToken,
      captchaToken,
      captchaAnswer,
    } = req.body as RegisterDto;

    const cfg = await getSystemConfig().catch(() => null);
    if (cfg?.securitySettings?.captchaOnPublicForms) {
      const challenge = await verifyPublicFormChallenge({
        turnstileToken,
        captchaToken,
        captchaAnswer,
        remoteIp: extractClientIp(req),
      });
      if (!challenge.ok) {
        throw new ValidationError(challenge.reason || "CAPTCHA verification required for registration");
      }
    }

    const breach = await checkPasswordBreachKAnonymity(password);
    if (breach.breached && cfg?.securitySettings?.blockBreachedPasswords) {
      throw new ValidationError(
        `This password appeared in ${breach.breachCount.toLocaleString()} known data breaches. Please choose a stronger password.`,
        [{ field: "body.password", message: "Password found in breach corpus (k-anonymity check)" }]
      );
    }

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new ConflictError("An account with this email already exists", [
        { field: "body.email", message: "Email is already registered" },
      ]);
    }

    const safeRole: Role = role === "Faculty" ? "Faculty" : "Student";
    const user = await User.create({
      name,
      email,
      passwordHash: hashPassword(password),
      role: safeRole,
      department: department || "General",
      studentOrStaffId: studentOrStaffId || "",
      phone: phone || "",
      whatsapp: whatsapp || phone || "",
    });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens.push(refreshToken);
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "USER_REGISTERED",
      targetType: "User",
      targetId: String(user._id),
      details: `Registered ${user.role} account`,
      ip: req.ip || "",
    });

    res.status(201).json({
      accessToken,
      refreshToken,
      passwordBreachWarning: breach.breached
        ? `Password appeared in ${breach.breachCount.toLocaleString()} known data breaches — consider rotating it.`
        : null,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        studentOrStaffId: user.studentOrStaffId,
        phone: user.phone,
        whatsapp: user.whatsapp,
      },
    });
  }
);

router.post(
  "/login",
  authRateLimiter,
  requireDatabase,
  validate(loginSchema),
  async (req: Request, res: Response) => {
    const { email, password, otpCode } = req.body as LoginDto;

    const user = await User.findOne({ email });
    if (!user) {
      throw new AuthError("Invalid email or password");
    }

    if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60_000);
      throw new AccountLockedError(
        `Account temporarily locked due to failed attempts. Try again in ${mins} minute(s).`
      );
    }

    const valid = verifyPassword(password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= 5) {
        user.lockUntil = new Date(Date.now() + 15 * 60_000);
        await AuditLog.create({
          actorId: String(user._id),
          actorEmail: user.email,
          actorRole: user.role,
          action: "ACCOUNT_LOCKED",
          targetType: "User",
          targetId: String(user._id),
          details: "Locked for 15 minutes after 5 failed login attempts.",
          ip: req.ip || "",
        });
      }
      await user.save();
      throw new AuthError("Invalid email or password");
    }

    if (user.twoFactorEnabled) {
      const code = String(otpCode || "").trim();
      if (!code) {
        res.status(200).json({
          requires2fa: true,
          message: "2FA verification code required.",
        });
        return;
      }
      const backupIdx = (user.twoFactorBackupCodes || []).indexOf(code.toUpperCase());
      const totpOk = verifyTotpCode(user.twoFactorSecret, code);
      if (!totpOk && backupIdx === -1) {
        throw new AuthError("Invalid 2FA authenticator or backup code");
      }
      if (backupIdx !== -1) {
        user.twoFactorBackupCodes.splice(backupIdx, 1);
      }
    }

    const sessionMeta = recordUserSession(user, req);
    const cfg = await getSystemConfig().catch(() => null);
    const currentGeo = extractGeoFromRequest(req);
    const travel = evaluateImpossibleTravel(
      user.lastLoginGeo,
      currentGeo,
      cfg?.securitySettings?.impossibleTravelKmh ?? 900
    );
    if (currentGeo) {
      user.lastLoginGeo = currentGeo;
    }
    if (travel.alert) {
      sessionMeta.suspicious = true;
      const lastSession = user.activeSessions[user.activeSessions.length - 1];
      if (lastSession) lastSession.suspicious = true;
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), refreshToken];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: travel.alert
        ? "IMPOSSIBLE_TRAVEL_ALERT"
        : sessionMeta.suspicious
          ? "SUSPICIOUS_LOGIN_DETECTED"
          : "USER_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: travel.alert
        ? `${travel.summary} (Session ${sessionMeta.sessionId})`
        : `Signed in as ${user.role} (Session ${sessionMeta.sessionId})`,
      ip: extractClientIp(req),
    });

    res.json({
      accessToken,
      refreshToken,
      sessionId: sessionMeta.sessionId,
      suspiciousLoginAlert: sessionMeta.suspicious,
      impossibleTravelAlert: travel.alert ? travel : null,
      user: serializeUserSummary(user),
    });
  }
);

router.post(
  "/sso",
  authRateLimiter,
  requireDatabase,
  validate(ssoSchema),
  async (req: Request, res: Response) => {
    const { provider, email: cleanEmail, name } = req.body as SsoDto;

    const cfg = await getSystemConfig().catch(() => null);
    const allowedDomain = String(cfg?.ssoSettings?.allowedDomain || "campus.edu").toLowerCase();
    if (!cleanEmail.endsWith(`@${allowedDomain}`) && !cleanEmail.endsWith(".edu")) {
      throw new ForbiddenError(
        `Institutional SSO requires a verified @${allowedDomain} or .edu domain email.`
      );
    }

    let user = await User.findOne({ email: cleanEmail });
    if (!user) {
      user = await User.create({
        name: String(name || cleanEmail.split("@")[0]).trim(),
        email: cleanEmail,
        passwordHash: hashPassword(crypto.randomBytes(24).toString("hex")),
        role: "Student",
        department: "Computer Science",
        ssoProvider: provider,
      });
    }

    const sessionMeta = recordUserSession(user, req);
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.ssoProvider = provider;
    user.refreshTokens = [...(user.refreshTokens || []).slice(-4), refreshToken];
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "SSO_LOGIN",
      targetType: "User",
      targetId: String(user._id),
      details: `Authenticated via ${provider.toUpperCase()} SSO (${sessionMeta.sessionId})`,
      ip: req.ip || "",
    });

    res.json({
      accessToken,
      refreshToken,
      sessionId: sessionMeta.sessionId,
      user: serializeUserSummary(user),
    });
  }
);

router.post("/2fa/setup", requireAuth, requireDatabase, async (req: Request, res: Response) => {
  if (!req.user) throw new AuthError();
  const user = await User.findById(req.user.sub);
  if (!user) throw new NotFoundError("User not found");

  const secret = generateTotpSecret();
  const backupCodes = Array.from({ length: 4 }, () =>
    crypto.randomBytes(4).toString("hex").toUpperCase()
  );
  user.twoFactorSecret = secret;
  user.twoFactorBackupCodes = backupCodes;
  await user.save();

  const otpauthUrl = `otpauth://totp/CampusCMS:${encodeURIComponent(user.email)}?secret=${secret}&issuer=CampusCMS`;
  res.json({ secret, otpauthUrl, backupCodes });
});

router.post(
  "/2fa/verify",
  requireAuth,
  requireDatabase,
  validate(verify2faSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const { code } = req.body as Verify2faDto;
    const user = await User.findById(req.user.sub);
    if (!user || !user.twoFactorSecret) {
      throw new ValidationError("Run 2FA setup first");
    }
    if (!verifyTotpCode(user.twoFactorSecret, code)) {
      throw new ValidationError("Invalid 6-digit 2FA verification code", [
        { field: "body.code", message: "Verification code did not match" },
      ]);
    }
    user.twoFactorEnabled = true;
    await user.save();

    await AuditLog.create({
      actorId: String(user._id),
      actorEmail: user.email,
      actorRole: user.role,
      action: "2FA_ENABLED",
      targetType: "User",
      targetId: String(user._id),
      details: "Enabled TOTP two-factor authentication",
      ip: req.ip || "",
    });

    res.json({ twoFactorEnabled: true, user: serializeUserSummary(user) });
  }
);

router.post("/2fa/disable", requireAuth, requireDatabase, async (req: Request, res: Response) => {
  if (!req.user) throw new AuthError();
  const user = await User.findById(req.user.sub);
  if (!user) throw new NotFoundError("User not found");
  user.twoFactorEnabled = false;
  user.twoFactorSecret = "";
  user.twoFactorBackupCodes = [];
  await user.save();
  res.json({ twoFactorEnabled: false, user: serializeUserSummary(user) });
});

router.get("/sessions", requireAuth, requireDatabase, async (req: Request, res: Response) => {
  if (!req.user) throw new AuthError();
  const user = await User.findById(req.user.sub, { activeSessions: 1 }).lean();
  if (!user) throw new NotFoundError("User not found");
  res.json(user.activeSessions || []);
});

router.delete(
  "/sessions/:sessionId",
  requireAuth,
  requireDatabase,
  validate(sessionParamsSchema),
  async (req: Request, res: Response) => {
    if (!req.user) throw new AuthError();
    const sessionId = String(req.params.sessionId);
    const user = await User.findByIdAndUpdate(
      req.user.sub,
      { $pull: { activeSessions: { sessionId } } },
      { returnDocument: "after", projection: { activeSessions: 1 } }
    );
    if (!user) throw new NotFoundError("User not found");
    res.json(user.activeSessions || []);
  }
);

router.post(
  "/refresh",
  authRateLimiter,
  requireDatabase,
  validate(refreshSchema),
  async (req: Request, res: Response) => {
    const { refreshToken } = req.body as RefreshDto;
    let decoded: RefreshTokenClaims;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      throw new AuthError("Expired or invalid refresh token");
    }

    const user = await User.findById(decoded.sub);
    if (!user || !(user.refreshTokens || []).includes(refreshToken)) {
      throw new AuthError("Invalid refresh token");
    }

    const newAccessToken = signAccessToken(user);
    const newRefreshToken = signRefreshToken(user);
    user.refreshTokens = [
      ...(user.refreshTokens || []).filter((t) => t !== refreshToken).slice(-4),
      newRefreshToken,
    ];
    await user.save();
    res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
  }
);

router.post(
  "/logout",
  requireDatabase,
  authenticateOptional,
  validate(logoutSchema),
  async (req: Request, res: Response) => {
    try {
      const { refreshToken } = req.body as LogoutDto;
      if (req.user?.sub && refreshToken) {
        await User.findByIdAndUpdate(req.user.sub, {
          $pull: { refreshTokens: refreshToken },
        });
      }
    } catch {
      // Logout should always appear idempotent to caller
    }
    res.json({ message: "Logged out" });
  }
);

router.get("/me", requireAuth, requireDatabase, async (req: Request, res: Response) => {
  if (!req.user) throw new AuthError();
  const user = await User.findById(req.user.sub, { passwordHash: 0, refreshTokens: 0 }).lean();
  if (!user) throw new NotFoundError("User not found");
  res.json({ ...user, id: String(user._id) });
});

export default router;
