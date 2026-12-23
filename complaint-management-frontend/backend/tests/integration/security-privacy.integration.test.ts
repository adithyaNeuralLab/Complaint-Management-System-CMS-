import crypto from "crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditLog, Complaint, User } from "../../models";
import {
  isEncryptedField,
  resetRuntimeEncryptionKeys,
  resetSecurityExtrasOverrides,
  setSecurityExtrasOverrides,
} from "../../services/security";
import { loginAs, resetTestDatabase, startTestContext, stopTestContext } from "./setup";

function solveMathCaptcha(question: string): number {
  const m = /What is (\d+)\s*([+−-])\s*(\d+)\?/.exec(question);
  if (!m) throw new Error(`Unexpected CAPTCHA question: ${question}`);
  const a = Number(m[1]);
  const b = Number(m[3]);
  return m[2] === "+" ? a + b : a - b;
}

function buildSignedWebAuthnAssertion(params: {
  challenge: string;
  privateKey: crypto.KeyObject;
  rpId?: string;
  signCount: number;
}) {
  const clientDataObj = {
    type: "webauthn.get",
    challenge: params.challenge,
    origin: "http://localhost:5173",
  };
  const clientDataBuf = Buffer.from(JSON.stringify(clientDataObj), "utf8");
  const rpHash = crypto.createHash("sha256").update(params.rpId || "localhost").digest();
  const flags = Buffer.from([0x05]); // UP + UV
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.signCount, 0);
  const authDataBuf = Buffer.concat([rpHash, flags, counterBuf]);

  const clientDataHash = crypto.createHash("sha256").update(clientDataBuf).digest();
  const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
  const sig = crypto.sign("sha256", signedPayload, params.privateKey);

  return {
    clientDataJSON: clientDataBuf.toString("base64url"),
    authenticatorData: authDataBuf.toString("base64url"),
    signature: sig.toString("base64url"),
  };
}

describe("Enterprise Security (WebAuthn Passkeys, RBAC Matrix, Audit Hash Chain, AES-256-GCM Rotation, DPDP/GDPR & Extras)", () => {
  let app: Express;

  beforeAll(async () => {
    app = await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    resetRuntimeEncryptionKeys();
    resetSecurityExtrasOverrides();
  });

  afterEach(() => {
    resetRuntimeEncryptionKeys();
    resetSecurityExtrasOverrides();
    delete process.env.TURNSTILE_SECRET_KEY;
  });

  afterAll(async () => {
    await stopTestContext();
  });

  it("supports WebAuthn Passkeys (platform + security keys) for passwordless login, 2FA, replay defense & revocation", async () => {
    const student = await loginAs(app, "student@campus.edu");

    // 1. Register a real ES256 P-256 platform passkey
    const regOpts = await request(app)
      .post("/api/security/webauthn/register/options")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ authenticatorAttachment: "platform" });
    expect(regOpts.status).toBe(200);
    expect(regOpts.body.publicKey.challenge).toBeTruthy();

    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const credentialId = "cred-platform-es256-001";
    const regClientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge: regOpts.body.publicKey.challenge,
        origin: "http://localhost:5173",
      })
    ).toString("base64url");

    const regVerify = await request(app)
      .post("/api/security/webauthn/register/verify")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        challengeToken: regOpts.body.challengeToken,
        credentialId,
        publicKeyPem,
        algorithm: "ES256",
        clientDataJSON: regClientData,
        deviceName: "MacBook Pro Touch ID",
        authenticatorType: "platform",
      });
    expect(regVerify.status).toBe(201);
    expect(regVerify.body.credential.deviceName).toBe("MacBook Pro Touch ID");

    // 2. List registered passkeys
    const listRes = await request(app)
      .get("/api/security/webauthn/credentials")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.credentials).toHaveLength(1);

    // 3. Passwordless login with real cryptographic ES256 assertion
    const loginOpts = await request(app)
      .post("/api/security/webauthn/login/options")
      .send({ email: "student@campus.edu" });
    expect(loginOpts.status).toBe(200);
    const assertion1 = buildSignedWebAuthnAssertion({
      challenge: loginOpts.body.publicKey.challenge,
      privateKey,
      signCount: 1,
    });
    const loginVerify = await request(app)
      .post("/api/security/webauthn/login/verify")
      .send({
        challengeToken: loginOpts.body.challengeToken,
        credentialId,
        ...assertion1,
      });
    expect(loginVerify.status).toBe(200);
    expect(loginVerify.body.authMethod).toBe("webauthn");
    expect(loginVerify.body.accessToken).toBeTruthy();

    // 4. Replaying the same challenge token must fail
    const replayRes = await request(app)
      .post("/api/security/webauthn/login/verify")
      .send({
        challengeToken: loginOpts.body.challengeToken,
        credentialId,
        ...assertion1,
      });
    expect(replayRes.status).toBe(400);

    // 5. Passkey as a 2FA option
    const twoFaOpts = await request(app)
      .post("/api/security/webauthn/2fa/options")
      .send({ email: "student@campus.edu" });
    expect(twoFaOpts.status).toBe(200);
    const assertion2 = buildSignedWebAuthnAssertion({
      challenge: twoFaOpts.body.publicKey.challenge,
      privateKey,
      signCount: 2,
    });
    const twoFaVerify = await request(app)
      .post("/api/security/webauthn/2fa/verify")
      .send({
        challengeToken: twoFaOpts.body.challengeToken,
        credentialId,
        ...assertion2,
      });
    expect(twoFaVerify.status).toBe(200);
    expect(twoFaVerify.body.verified2fa).toBe(true);

    // 6. Revoke credential
    const delRes = await request(app)
      .delete(`/api/security/webauthn/credentials/${credentialId}`)
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });

  it("enforces Fine-Grained Permission Matrix: 7 migrated roles + Super Admin custom roles & toggles", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const superAdmin = await loginAs(app, "superadmin@campus.edu");

    const rolesRes = await request(app)
      .get("/api/security/rbac/roles")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.roles.length).toBeGreaterThanOrEqual(7);

    // Regular Admin cannot edit RBAC matrix (Super Admin only)
    const adminCreate = await request(app)
      .post("/api/security/rbac/roles")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ name: "Unauthorized Role", permissions: ["report.export"] });
    expect(adminCreate.status).toBe(403);

    // Super Admin creates custom role & toggles permissions
    const createRes = await request(app)
      .post("/api/security/rbac/roles")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`)
      .send({
        name: "Campus Auditor",
        description: "Read-only audit & export specialist",
        permissions: ["audit.verify", "report.export", "budget.view"],
      });
    expect(createRes.status).toBe(201);

    const updateRes = await request(app)
      .put("/api/security/rbac/roles/Campus%20Auditor")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`)
      .send({ permissions: ["audit.verify", "report.export", "budget.sign"] });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.role.permissions).toContain("budget.sign");

    // Cannot delete built-in system roles
    const delBuiltIn = await request(app)
      .delete("/api/security/rbac/roles/Student")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`);
    expect(delBuiltIn.status).toBe(403);

    // Can delete custom role
    const delCustom = await request(app)
      .delete("/api/security/rbac/roles/Campus%20Auditor")
      .set("Authorization", `Bearer ${superAdmin.accessToken}`);
    expect(delCustom.status).toBe(200);
  });

  it("maintains tamper-evident SHA-256 hash-chained audit logs and detects DB tampering", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    const validRes = await request(app)
      .get("/api/security/audit/verify")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(validRes.status).toBe(200);
    expect(validRes.body.valid).toBe(true);
    expect(validRes.body.checkedCount).toBeGreaterThanOrEqual(1);

    // Tamper directly in MongoDB collection bypassing Mongoose hooks
    const firstLog = await AuditLog.findOne({}).sort({ seq: 1 }).lean();
    expect(firstLog).toBeTruthy();
    await AuditLog.collection.updateOne(
      { _id: firstLog!._id },
      { $set: { details: "TAMPERED_MALICIOUS_EDIT" } }
    );

    const tamperedRes = await request(app)
      .get("/api/security/audit/verify")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(tamperedRes.status).toBe(200);
    expect(tamperedRes.body.valid).toBe(false);
    expect(tamperedRes.body.issues.length).toBeGreaterThanOrEqual(1);
    expect(tamperedRes.body.issues[0].reason).toContain("Payload hash mismatch");
  });

  it("encrypts confidential complaint fields at rest (AES-256-GCM) and supports zero-downtime key rotation", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    const secretDesc = "Confidential safety witness statement — Room 402 incident";
    const createRes = await request(app)
      .post("/api/complaints")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({
        student_name: "Aarav Sharma",
        student_email: "student@campus.edu",
        student_phone: "+91-98450-99999",
        category: "Safety & Ethics",
        location: "Block B",
        description: secretDesc,
        is_confidential: true,
      });
    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.complaint_id as string;

    // Inspect raw MongoDB record — must be ciphertext envelope enc:v1:k1:...
    const rawDoc = await Complaint.findOne({ complaint_id: ticketId }).lean();
    expect(isEncryptedField(rawDoc?.description)).toBe(true);
    expect(rawDoc?.description).toMatch(/^enc:v1:k1:/);
    expect(rawDoc?.description).not.toContain("witness statement");

    // Authorized admin reading via API gets decrypted plaintext
    const listRes = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    const found = listRes.body.find((c: { complaint_id: string }) => c.complaint_id === ticketId);
    expect(found?.description).toBe(secretDesc);

    // Rotate active encryption key k1 -> k2
    const rotateRes = await request(app)
      .post("/api/security/encryption/rotate")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ newKeyId: "k2" });
    expect(rotateRes.status).toBe(200);
    expect(rotateRes.body.activeKeyId).toBe("k2");
    expect(rotateRes.body.rotatedComplaints).toBeGreaterThanOrEqual(1);

    // Raw MongoDB record is now re-encrypted with k2 and still decrypts transparently
    const rotatedRaw = await Complaint.findOne({ complaint_id: ticketId }).lean();
    expect(rotatedRaw?.description).toMatch(/^enc:v1:k2:/);

    const listAfter = await request(app)
      .get("/api/complaints")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    const foundAfter = listAfter.body.find(
      (c: { complaint_id: string }) => c.complaint_id === ticketId
    );
    expect(foundAfter?.description).toBe(secretDesc);
  });

  it("supports DPDP / GDPR consents, Download My Data export, Admin-approved Erasure & Retention purge", async () => {
    const admin = await loginAs(app, "admin@campus.edu");
    const student = await loginAs(app, "student@campus.edu");

    // 1. Consent grant & withdrawal
    const grantRes = await request(app)
      .post("/api/privacy/consents")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ purpose: "ai_assistance", granted: true, version: "2026.1" });
    expect(grantRes.status).toBe(201);

    const consentsRes = await request(app)
      .get("/api/privacy/consents")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(consentsRes.status).toBe(200);
    expect(consentsRes.body.history.length).toBeGreaterThanOrEqual(1);

    // 2. Download My Data portability export
    const exportRes = await request(app)
      .get("/api/privacy/export-my-data")
      .set("Authorization", `Bearer ${student.accessToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.exportFormat).toBe("DPDP-GDPR-PORTABILITY-v1");
    expect(exportRes.body.profile.email).toBe("student@campus.edu");
    expect(Array.isArray(exportRes.body.complaints)).toBe(true);

    // 3. Right to Erasure workflow with Admin approval
    const reqRes = await request(app)
      .post("/api/privacy/erasure-requests")
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ reason: "Graduated student exercising DPDP Section 12 right to erasure" });
    expect(reqRes.status).toBe(201);
    const requestId = reqRes.body.request.requestId as string;

    // Student cannot self-approve
    const studentApprove = await request(app)
      .post(`/api/privacy/erasure-requests/${requestId}/review`)
      .set("Authorization", `Bearer ${student.accessToken}`)
      .send({ decision: "approve" });
    expect(studentApprove.status).toBe(403);

    // Admin approves -> account & linked complaints anonymized
    const approveRes = await request(app)
      .post(`/api/privacy/erasure-requests/${requestId}/review`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ decision: "approve", reviewNote: "Verified graduation clearance" });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.request.status).toBe("Completed");

    const erasedUser = await User.findById(student.user.id).lean();
    expect(erasedUser?.isAnonymized).toBe(true);
    expect(erasedUser?.name).toMatch(/^Anonymized User #/);
    expect(erasedUser?.phone).toBe("");

    // 4. Configurable retention policy & dry-run / live purge
    const putRet = await request(app)
      .put("/api/privacy/retention")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ retentionDaysResolved: 180, autoPurgeEnabled: true });
    expect(putRet.status).toBe(200);
    expect(putRet.body.privacySettings.retentionDaysResolved).toBe(180);

    const runPurge = await request(app)
      .post("/api/privacy/retention/run")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ dryRun: false, retentionDaysResolvedOverride: 0 });
    expect(runPurge.status).toBe(200);
    expect(runPurge.body.summary.dryRun).toBe(false);
  });

  it("enforces CAPTCHA/Turnstile, IP CIDR deny list, impossible-travel alerts, HIBP k-anonymity & CSP report-only", async () => {
    const admin = await loginAs(app, "admin@campus.edu");

    // 1. Password breach check (k-anonymity)
    const breachedRes = await request(app)
      .post("/api/security/password-breach-check")
      .send({ password: "password" });
    expect(breachedRes.status).toBe(200);
    expect(breachedRes.body.breached).toBe(true);
    expect(breachedRes.body.hashPrefix).toBe("5BAA6");

    const safeRes = await request(app)
      .post("/api/security/password-breach-check")
      .send({ password: "Campus$Unique#2026!StrongPwd" });
    expect(safeRes.status).toBe(200);
    expect(safeRes.body.breached).toBe(false);

    // 2. Enable CAPTCHA enforcement, breach blocking, and IP deny-list CIDR
    const setRes = await request(app)
      .put("/api/security/settings")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({
        captchaOnPublicForms: true,
        blockBreachedPasswords: true,
        ipDenyList: ["203.0.113.0/24"],
        impossibleTravelKmh: 900,
        cspReportOnly: true,
      });
    expect(setRes.status).toBe(200);

    // 3. IP CIDR deny list blocks 203.0.113.42
    const blockedIpRes = await request(app)
      .get("/api/complaints")
      .set("X-Client-Ip", "203.0.113.42");
    expect(blockedIpRes.status).toBe(403);

    // 4. Registration without CAPTCHA is rejected when captchaOnPublicForms=true
    const regNoCap = await request(app).post("/api/auth/register").send({
      name: "New User",
      email: "newuser@campus.edu",
      password: "Campus$Unique#2026!StrongPwd",
    });
    expect(regNoCap.status).toBe(400);

    // Registration with valid CAPTCHA + breached password is blocked when blockBreachedPasswords=true
    const cap1 = await request(app).get("/api/security/captcha");
    const regBreached = await request(app).post("/api/auth/register").send({
      name: "New User",
      email: "newuser@campus.edu",
      password: "password",
      captchaToken: cap1.body.challengeToken,
      captchaAnswer: solveMathCaptcha(cap1.body.question),
    });
    expect(regBreached.status).toBe(400);

    // Registration with valid CAPTCHA + strong password succeeds
    const cap2 = await request(app).get("/api/security/captcha");
    const regOk = await request(app).post("/api/auth/register").send({
      name: "New User",
      email: "newuser@campus.edu",
      password: "Campus$Unique#2026!StrongPwd",
      captchaToken: cap2.body.challengeToken,
      captchaAnswer: solveMathCaptcha(cap2.body.question),
    });
    expect(regOk.status).toBe(201);

    // 5. Cloudflare Turnstile verification with mocked siteverify
    process.env.TURNSTILE_SECRET_KEY = "test-turnstile-secret";
    setSecurityExtrasOverrides({
      fetchImpl: vi.fn(async () =>
        new Response(JSON.stringify({ success: true }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const tsVerify = await request(app)
      .post("/api/security/captcha/verify")
      .send({ turnstileToken: "cf-valid-token" });
    expect(tsVerify.status).toBe(200);
    expect(tsVerify.body.provider).toBe("turnstile");

    // 6. Impossible-travel login detection (Bengaluru -> London immediately)
    const loginBlr = await request(app)
      .post("/api/auth/login")
      .set("X-Geo-Lat", "12.9716")
      .set("X-Geo-Lon", "77.5946")
      .set("X-Geo-City", "Bengaluru")
      .set("X-Geo-Country", "IN")
      .send({ email: "faculty@campus.edu", password: "Password@123" });
    expect(loginBlr.status).toBe(200);
    expect(loginBlr.body.impossibleTravelAlert).toBeNull();

    const loginLon = await request(app)
      .post("/api/auth/login")
      .set("X-Geo-Lat", "51.5072")
      .set("X-Geo-Lon", "-0.1276")
      .set("X-Geo-City", "London")
      .set("X-Geo-Country", "GB")
      .send({ email: "faculty@campus.edu", password: "Password@123" });
    expect(loginLon.status).toBe(200);
    expect(loginLon.body.impossibleTravelAlert?.alert).toBe(true);
    expect(loginLon.body.impossibleTravelAlert?.distanceKm).toBeGreaterThan(7000);

    // 7. CSP Report-Only header & violation collector + Headers Review
    expect(loginLon.headers["content-security-policy-report-only"]).toContain("default-src 'self'");
    const cspRep = await request(app)
      .post("/api/security/csp-report")
      .send({ "csp-report": { "violated-directive": "script-src", "blocked-uri": "https://evil.example/x.js" } });
    expect(cspRep.status).toBe(202);

    const reviewRes = await request(app)
      .get("/api/security/headers-review")
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.cspMode).toBe("report-only");
    expect(reviewRes.body.recentCspViolations.length).toBeGreaterThanOrEqual(1);
  });
});
