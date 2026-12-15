import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";

import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  verifyAccessToken,
  sanitizeValue,
  isSafeExternalUrl,
  validateUploadMagicBytes,
} from "../utils/security";
import {
  classifyComplaint,
  computePriorityTier,
  findSimilarComplaints,
  predictCampusIssues,
} from "../utils/nlpEngine";

// ===============================
// 1. SECURITY UTILITY UNIT TESTS
// ===============================

test("Password hashing uses random salts and constant-time verification", () => {
  const h1 = hashPassword("StrongPass@2026");
  const h2 = hashPassword("StrongPass@2026");
  assert.notEqual(h1, h2);
  assert.equal(verifyPassword("StrongPass@2026", h1), true);
  assert.equal(verifyPassword("WrongPass", h1), false);
  assert.equal(verifyPassword("StrongPass@2026", "malformed"), false);
});

test("JWT access tokens sign claims and reject tampering", () => {
  const token = signAccessToken({
    _id: "user123",
    email: "student@campus.edu",
    name: "Aarav",
    role: "Student",
    department: "CS",
  });
  const decoded = verifyAccessToken(token);
  assert.equal(decoded.role, "Student");
  assert.equal(decoded.email, "student@campus.edu");

  const tampered = token.slice(0, -4) + "AAAA";
  assert.throws(() => verifyAccessToken(tampered));
});

test("sanitizeValue strips script tags, NoSQL $ operators, dotted keys, and prototype pollution keys", () => {
  const malicious = JSON.parse(
    '{"name":"<script>alert(1)</script>Alice","$where":"1==1","a.b":"x","__proto__":{"polluted":true},"constructor":{"x":1}}'
  ) as Record<string, unknown>;
  const clean = sanitizeValue(malicious);
  assert.equal(clean.name, "Alice");
  assert.equal(Object.hasOwn(clean, "$where"), false);
  assert.equal(Object.hasOwn(clean, "a.b"), false);
  assert.equal(Object.hasOwn(clean, "__proto__"), false);
  assert.equal(Object.hasOwn(clean, "constructor"), false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("isSafeExternalUrl blocks SSRF targets and non-HTTPS schemes", () => {
  assert.equal(isSafeExternalUrl(""), true);
  assert.equal(isSafeExternalUrl("https://hooks.campus-alerts.example.com/notify"), true);
  assert.equal(isSafeExternalUrl("http://hooks.example.com/notify"), false);
  assert.equal(isSafeExternalUrl("https://localhost:5000/admin"), false);
  assert.equal(isSafeExternalUrl("https://127.0.0.1/secret"), false);
  assert.equal(isSafeExternalUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafeExternalUrl("https://10.0.0.5/internal"), false);
  assert.equal(isSafeExternalUrl("https://192.168.1.10/router"), false);
  assert.equal(isSafeExternalUrl("https://172.16.5.4/internal"), false);
});

test("validateUploadMagicBytes verifies binary headers and rejects spoofed HTML", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cms-magic-"));
  try {
    const validPng = path.join(tmpDir, "ok.png");
    fs.writeFileSync(
      validPng,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    );
    assert.equal(validateUploadMagicBytes(validPng, "image/png"), true);

    const spoofedPng = path.join(tmpDir, "xss.png");
    fs.writeFileSync(spoofedPng, "<html><script>alert(1)</script></html>");
    assert.equal(validateUploadMagicBytes(spoofedPng, "image/png"), false);

    const validPdf = path.join(tmpDir, "doc.pdf");
    fs.writeFileSync(validPdf, "%PDF-1.7\n1 0 obj\n<<>>\nendobj");
    assert.equal(validateUploadMagicBytes(validPdf, "application/pdf"), true);
    assert.equal(validateUploadMagicBytes(spoofedPng, "application/pdf"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ===============================
// 2. NLP, PRIORITY & PREDICTION TESTS
// ===============================

test("NLP engine classifies complaints, calculates priority matrix, duplicates, and predictions", () => {
  const ai = classifyComplaint("Sparking power outlet and fire hazard in hostel room");
  assert.equal(ai.priority, "High");
  assert.ok(ai.confidence >= 60);

  const matrix = computePriorityTier(5, 5, 4);
  assert.equal(matrix.priority_score, 100);
  assert.equal(matrix.priority, "High");

  const dups = findSimilarComplaints("Wi-Fi disconnects every 10 minutes in Central Library", [
    {
      complaint_id: "C002",
      category: "IT & Wi-Fi",
      status: "Escalated",
      location: "Central Library",
      description: "Campus Wi-Fi drops every 10 minutes in the quiet reading zone",
    },
  ]);
  assert.ok(dups.length >= 1);
  assert.equal(dups[0].complaint_id, "C002");

  const pred = predictCampusIssues([
    {
      category: "Hostel",
      status: "Pending",
      priority: "High",
      is_overdue: true,
      campus_zone: "Hostel Block B",
      description: "geyser leak",
    },
    {
      category: "Hostel",
      status: "Escalated",
      priority: "High",
      is_overdue: true,
      campus_zone: "Hostel Block B",
      description: "water leak",
    },
  ]);
  assert.equal(pred.overallRiskLevel, "High");
  assert.equal(pred.predictions[0].category, "Hostel");
});

// ===============================
// 3. LIVE API, RBAC & SECURITY HEADERS TESTS
// ===============================

interface ApiErrorPayload {
  success: boolean;
  code: string;
  message: string;
  details: unknown[];
}

interface AuthResponsePayload {
  accessToken: string;
  refreshToken: string;
  user: { role: string };
}

test("Live Express API enforces headers, CORS, RBAC, PII redaction, token rotation, SSRF & upload guards", async (t) => {
  const { default: app } = await import("../server");
  const { User } = await import("../models");

  // Wait for MongoDB connection up to 5s
  for (let i = 0; i < 25 && mongoose.connection.readyState !== 1; i += 1) {
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(
    mongoose.connection.readyState,
    1,
    "MongoDB must be connected for API integration tests"
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await User.deleteOne({ email: "locktest@campus.edu" }).catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  });

  // 1) Security headers, X-Request-Id, health probes & CORS
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
  assert.equal(healthRes.headers.get("x-powered-by"), null);
  assert.ok(healthRes.headers.get("x-request-id"));

  const liveRes = await fetch(`${baseUrl}/api/health/live`);
  assert.equal(liveRes.status, 200);
  assert.equal(((await liveRes.json()) as { status: string }).status, "alive");

  const readyRes = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(readyRes.status, 200);
  assert.equal(((await readyRes.json()) as { status: string }).status, "ready");

  const badCorsRes = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "https://evil.example.com" },
  });
  assert.equal(badCorsRes.status, 403);
  const badCorsBody = (await badCorsRes.json()) as ApiErrorPayload;
  assert.equal(badCorsBody.success, false);
  assert.equal(badCorsBody.code, "CORS_FORBIDDEN");

  // 2) Unauthenticated RBAC & PII redaction
  const unauthDelete = await fetch(`${baseUrl}/api/complaints/C001`, { method: "DELETE" });
  assert.equal(unauthDelete.status, 401);
  const unauthBody = (await unauthDelete.json()) as ApiErrorPayload;
  assert.equal(unauthBody.success, false);
  assert.equal(unauthBody.code, "AUTH_ERROR");
  assert.ok(Array.isArray(unauthBody.details));

  const unauthNotif = await fetch(`${baseUrl}/api/notifications`);
  assert.equal(unauthNotif.status, 401);

  const unauthList = await fetch(`${baseUrl}/api/complaints`);
  assert.equal(unauthList.status, 200);
  const publicTickets = (await unauthList.json()) as Array<{
    student_email: string;
    student_phone?: string;
  }>;
  assert.ok(publicTickets.length > 0);
  for (const ticket of publicTickets) {
    assert.equal(ticket.student_email, "");
    assert.equal(ticket.student_phone || "", "");
  }

  // 3) Student role restrictions
  const stuLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "student@campus.edu", password: "Password@123" }),
  });
  assert.equal(stuLogin.status, 200);
  const stuData = (await stuLogin.json()) as AuthResponsePayload;
  assert.equal(stuData.user.role, "Student");

  const stuDeleteAttempt = await fetch(`${baseUrl}/api/complaints/C001`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${stuData.accessToken}` },
  });
  assert.equal(stuDeleteAttempt.status, 403);

  const stuAdminAttempt = await fetch(`${baseUrl}/api/admin/audit-logs`, {
    headers: { Authorization: `Bearer ${stuData.accessToken}` },
  });
  assert.equal(stuAdminAttempt.status, 403);

  // 4) Refresh token rotation & reuse rejection
  const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: stuData.refreshToken }),
  });
  assert.equal(refreshRes.status, 200);
  const rotated = (await refreshRes.json()) as { accessToken: string; refreshToken: string };
  assert.ok(rotated.accessToken);
  assert.ok(rotated.refreshToken);

  const reuseOld = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: stuData.refreshToken }),
  });
  assert.equal(reuseOld.status, 401);

  // 5) Admin lifecycle, SSRF block, upload magic-byte check & cleanup
  const admLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@campus.edu", password: "Password@123" }),
  });
  assert.equal(admLogin.status, 200);
  const admData = (await admLogin.json()) as AuthResponsePayload;
  const admHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${admData.accessToken}`,
  };

  // SSRF attempt on config webhook (Zod validation rejects private metadata IP)
  const ssrfConfigRes = await fetch(`${baseUrl}/api/admin/config`, {
    method: "PUT",
    headers: admHeaders,
    body: JSON.stringify({
      notificationChannels: {
        emailEnabled: true,
        emailWebhookUrl: "https://169.254.169.254/latest/meta-data",
      },
    }),
  });
  assert.equal(ssrfConfigRes.status, 400);
  const ssrfBody = (await ssrfConfigRes.json()) as ApiErrorPayload;
  assert.equal(ssrfBody.success, false);
  assert.equal(ssrfBody.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(ssrfBody.details) && ssrfBody.details.length >= 1);

  // Spoofed upload test
  const spoofForm = new FormData();
  spoofForm.append(
    "files",
    new Blob(["<script>alert(1)</script>"], { type: "image/png" }),
    "evil.png"
  );
  const spoofUpload = await fetch(`${baseUrl}/api/upload`, {
    method: "POST",
    body: spoofForm,
  });
  assert.equal(spoofUpload.status, 400);

  // Valid upload test + cleanup
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const validForm = new FormData();
  validForm.append("files", new Blob([pngBytes], { type: "image/png" }), "evidence.png");
  const validUpload = await fetch(`${baseUrl}/api/upload`, {
    method: "POST",
    body: validForm,
  });
  assert.equal(validUpload.status, 201);
  const uploadedJson = (await validUpload.json()) as { files: Array<{ filename: string }> };
  assert.equal(uploadedJson.files.length, 1);
  const uploadedFilePath = path.join(__dirname, "..", "uploads", uploadedJson.files[0].filename);
  if (fs.existsSync(uploadedFilePath)) fs.unlinkSync(uploadedFilePath);

  // Create -> Resolve -> Survey -> Comment (anti-spoofing) -> Reopen -> Delete test ticket
  const createRes = await fetch(`${baseUrl}/api/complaints`, {
    method: "POST",
    headers: admHeaders,
    body: JSON.stringify({
      complaint_id: "C999",
      student_name: "Security Test Student",
      category: "IT & Wi-Fi",
      description: "Automated integration test ticket for Wi-Fi portal outage",
      urgency: 4,
      severity: 4,
      impact: 3,
      attachments: [
        {
          filename: "evil",
          originalName: "evil.html",
          mimeType: "text/html",
          size: 10,
          url: "javascript:alert(1)",
        },
        {
          filename: "ok.png",
          originalName: "ok.png",
          mimeType: "image/png",
          size: 100,
          url: "/uploads/ok.png",
        },
      ],
    }),
  });
  assert.equal(createRes.status, 201);
  const createdDoc = (await createRes.json()) as { attachments: Array<{ url: string }> };
  assert.equal(createdDoc.attachments.length, 1);
  assert.equal(createdDoc.attachments[0].url, "/uploads/ok.png");

  // Unauthenticated comment & survey must be rejected
  const unauthComment = await fetch(`${baseUrl}/api/complaints/C999/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ author: "Fake Admin", role: "Administrator", message: "Spoof" }),
  });
  assert.equal(unauthComment.status, 401);

  // Authenticated student comment must use JWT role (cannot spoof Administrator)
  const stuComment = await fetch(`${baseUrl}/api/complaints/C999/comments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${stuData.accessToken}`,
    },
    body: JSON.stringify({
      author: "Fake Admin",
      role: "Administrator",
      message: "Legit follow-up",
    }),
  });
  assert.equal(stuComment.status, 201);
  const commentedDoc = (await stuComment.json()) as { comments: Array<{ role: string }> };
  assert.equal(commentedDoc.comments.at(-1)?.role, "Student");

  // Unauthenticated config must not expose webhook URLs or ERP endpoints
  const publicCfgRes = await fetch(`${baseUrl}/api/config`);
  assert.equal(publicCfgRes.status, 200);
  const publicCfg = (await publicCfgRes.json()) as {
    erpIntegration?: unknown;
    notificationChannels: { emailWebhookUrl?: unknown };
  };
  assert.equal(publicCfg.erpIntegration, undefined);
  assert.equal(publicCfg.notificationChannels.emailWebhookUrl, undefined);

  const resolveRes = await fetch(`${baseUrl}/api/complaints/C999`, {
    method: "PUT",
    headers: admHeaders,
    body: JSON.stringify({ status: "Resolved", feedback: "Fixed in test" }),
  });
  assert.equal(resolveRes.status, 200);

  // Non-owner student cannot submit survey on another user's ticket
  const stuSurveyAttempt = await fetch(`${baseUrl}/api/complaints/C999/survey`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${stuData.accessToken}`,
    },
    body: JSON.stringify({ overall: 1, comment: "Sabotage" }),
  });
  assert.equal(stuSurveyAttempt.status, 403);

  const reopenRes = await fetch(`${baseUrl}/api/complaints/C999/reopen`, {
    method: "POST",
    headers: admHeaders,
    body: JSON.stringify({ reason: "Issue recurred during verification" }),
  });
  assert.equal(reopenRes.status, 200);
  const reopenedDoc = (await reopenRes.json()) as { reopen_count: number };
  assert.equal(reopenedDoc.reopen_count, 1);

  const delRes = await fetch(`${baseUrl}/api/complaints/C999`, {
    method: "DELETE",
    headers: admHeaders,
  });
  assert.equal(delRes.status, 200);

  // 6) Account lockout after 5 failed attempts
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Lock Test",
      email: "locktest@campus.edu",
      password: "Password@123",
    }),
  });
  assert.equal(regRes.status, 201);

  for (let i = 0; i < 5; i += 1) {
    const badAttempt = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "locktest@campus.edu", password: "WrongPassword" }),
    });
    assert.equal(badAttempt.status, 401);
  }
  const lockedAttempt = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "locktest@campus.edu", password: "Password@123" }),
  });
  assert.equal(lockedAttempt.status, 423);
});
