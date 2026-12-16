import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { generateTotpToken } from "../../utils/security";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Auth API Integration (Login, Lockout, Refresh Rotation, 2FA, SSO, Sessions)", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("lists seeded demo accounts", async () => {
    const res = await request(app).get("/api/auth/demo-accounts").expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(5);
  });

  it("registers a new account, rejects duplicates (409), and validates payloads (400)", async () => {
    const invalid = await request(app)
      .post("/api/auth/register")
      .send({ name: "", email: "invalid-email", password: "123" })
      .expect(400);
    expect(invalid.body.success).toBe(false);
    expect(invalid.body.code).toBe("VALIDATION_ERROR");
    expect(invalid.body.details.length).toBeGreaterThan(0);

    const created = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Priya Nair",
        email: "priya.nair@campus.edu",
        password: "StrongPassword@2026",
        role: "Administrator", // Must be downgraded to Student
        department: "Electronics",
      })
      .expect(201);

    expect(created.body.accessToken).toBeTruthy();
    expect(created.body.refreshToken).toBeTruthy();
    expect(created.body.user.role).toBe("Student");

    const dup = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Priya Duplicate",
        email: "priya.nair@campus.edu",
        password: "StrongPassword@2026",
      })
      .expect(409);
    expect(dup.body.code).toBe("CONFLICT");
  });

  it("locks account for 15 minutes after 5 failed login attempts (423)", async () => {
    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app)
        .post("/api/auth/login")
        .send({ email: "student@campus.edu", password: "WrongPassword!" })
        .expect(401);
      expect(bad.body.code).toBe("AUTH_ERROR");
    }

    const locked = await request(app)
      .post("/api/auth/login")
      .send({ email: "student@campus.edu", password: "Password@123" })
      .expect(423);
    expect(locked.body.success).toBe(false);
    expect(locked.body.code).toBe("ACCOUNT_LOCKED");
  });

  it("rotates refresh tokens and rejects reuse of consumed refresh tokens", async () => {
    const session = await loginAs(app, "student@campus.edu");

    const rotated = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    expect(rotated.body.accessToken).toBeTruthy();
    expect(rotated.body.refreshToken).not.toBe(session.refreshToken);

    // Reusing old token must be rejected
    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(401);

    // Logout revokes current refresh token
    await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${rotated.body.accessToken}`)
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(200);

    await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(401);
  });

  it("enforces full RFC 6238 TOTP 2FA lifecycle (setup, verify, login challenge, backup code, disable)", async () => {
    const session = await loginAs(app, "faculty@campus.edu");
    const authHeader = `Bearer ${session.accessToken}`;

    // Setup 2FA
    const setupRes = await request(app)
      .post("/api/auth/2fa/setup")
      .set("Authorization", authHeader)
      .expect(200);
    expect(setupRes.body.secret).toBeTruthy();
    expect(setupRes.body.otpauthUrl).toContain("otpauth://totp/");
    expect(setupRes.body.backupCodes).toHaveLength(4);

    // Reject wrong 6-digit code
    await request(app)
      .post("/api/auth/2fa/verify")
      .set("Authorization", authHeader)
      .send({ code: "000000" })
      .expect(400);

    // Verify with valid TOTP token
    const validOtp = generateTotpToken(setupRes.body.secret, 0);
    const verifyRes = await request(app)
      .post("/api/auth/2fa/verify")
      .set("Authorization", authHeader)
      .send({ code: validOtp })
      .expect(200);
    expect(verifyRes.body.twoFactorEnabled).toBe(true);

    // Login without otpCode prompts requires2fa
    const challengeRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "faculty@campus.edu", password: "Password@123" })
      .expect(200);
    expect(challengeRes.body.requires2fa).toBe(true);

    // Login with invalid OTP rejected
    await request(app)
      .post("/api/auth/login")
      .send({ email: "faculty@campus.edu", password: "Password@123", otpCode: "999999" })
      .expect(401);

    // Login with valid TOTP succeeds
    const otpLogin = await request(app)
      .post("/api/auth/login")
      .send({
        email: "faculty@campus.edu",
        password: "Password@123",
        otpCode: generateTotpToken(setupRes.body.secret, 0),
      })
      .expect(200);
    expect(otpLogin.body.accessToken).toBeTruthy();

    // Login with single-use backup code succeeds once, fails on reuse
    const backupCode = setupRes.body.backupCodes[0] as string;
    await request(app)
      .post("/api/auth/login")
      .send({ email: "faculty@campus.edu", password: "Password@123", otpCode: backupCode })
      .expect(200);
    await request(app)
      .post("/api/auth/login")
      .send({ email: "faculty@campus.edu", password: "Password@123", otpCode: backupCode })
      .expect(401);

    // Disable 2FA
    const disableRes = await request(app)
      .post("/api/auth/2fa/disable")
      .set("Authorization", `Bearer ${otpLogin.body.accessToken}`)
      .expect(200);
    expect(disableRes.body.twoFactorEnabled).toBe(false);
  });

  it("supports Google & Microsoft institutional SSO and blocks non-institutional domains", async () => {
    const googleRes = await request(app)
      .post("/api/auth/sso")
      .send({ provider: "google", email: "new.sso.student@campus.edu", name: "SSO Student" })
      .expect(200);
    expect(googleRes.body.accessToken).toBeTruthy();
    expect(googleRes.body.user.ssoProvider).toBe("google");

    const msRes = await request(app)
      .post("/api/auth/sso")
      .send({ provider: "microsoft", email: "student@campus.edu" })
      .expect(200);
    expect(msRes.body.user.ssoProvider).toBe("microsoft");

    const blockedDomain = await request(app)
      .post("/api/auth/sso")
      .send({ provider: "google", email: "outsider@gmail.com" })
      .expect(403);
    expect(blockedDomain.body.code).toBe("FORBIDDEN");

    await request(app)
      .post("/api/auth/sso")
      .send({ provider: "github", email: "student@campus.edu" })
      .expect(400);
  });

  it("returns profile via /me and lists & revokes active device sessions", async () => {
    const session = await loginAs(app, "student@campus.edu");
    const authHeader = `Bearer ${session.accessToken}`;

    const meRes = await request(app).get("/api/auth/me").set("Authorization", authHeader).expect(200);
    expect(meRes.body.email).toBe("student@campus.edu");
    expect(meRes.body.passwordHash).toBeUndefined();

    const sessionsRes = await request(app)
      .get("/api/auth/sessions")
      .set("Authorization", authHeader)
      .expect(200);
    expect(sessionsRes.body.length).toBeGreaterThanOrEqual(1);
    const sid = sessionsRes.body[0].sessionId as string;

    const afterRevoke = await request(app)
      .delete(`/api/auth/sessions/${sid}`)
      .set("Authorization", authHeader)
      .expect(200);
    expect(afterRevoke.body.some((s: { sessionId: string }) => s.sessionId === sid)).toBe(false);
  });
});
