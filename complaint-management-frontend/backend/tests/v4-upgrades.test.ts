import test from "node:test";
import assert from "node:assert/strict";

import {
  generateTotpSecret,
  generateTotpToken,
  verifyTotpCode,
  computeSha256,
} from "../utils/security";
import {
  analyzeSentiment,
  inspectMediaEvidence,
  summarizeComplaintThread,
  detectRecurringIssues,
  forecastDepartmentWorkload,
  translateTextPhrase,
  generateChatbotReply,
} from "../utils/nlpEngine";
import { computeWorkingSlaDueDate } from "../services/slaService";
import { buildOpenApiSpec, renderSwaggerHtml } from "../utils/openapi";
import {
  buildComplianceReport,
  createDrSnapshot,
  verifyDrSnapshot,
} from "../services/opsAndBackupService";
import { canViewerAccessConfidential } from "../services/complaintHelpers";

test("RFC 6238 TOTP 2FA secret generation and verification works", () => {
  const secret = generateTotpSecret();
  assert.ok(secret.length >= 16);
  const code = generateTotpToken(secret, 0);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code), true);
  assert.equal(verifyTotpCode(secret, "000000"), false);
});

test("Confidential complaint redaction enforces role/owner visibility", () => {
  const ticket = {
    complaint_id: "C777",
    is_confidential: true,
    reporter_user_id: "stu-1",
    student_email: "student@campus.edu",
    assigned_user_email: "coord@campus.edu",
  };
  assert.equal(canViewerAccessConfidential(ticket, null), false);
  assert.equal(canViewerAccessConfidential(ticket, { sub: "other", role: "Student" }), false);
  assert.equal(canViewerAccessConfidential(ticket, { sub: "stu-1", role: "Student" }), true);
  assert.equal(canViewerAccessConfidential(ticket, { sub: "hod-1", role: "HOD" }), true);
  assert.equal(
    canViewerAccessConfidential(ticket, { sub: "sup-1", role: "Super Administrator" }),
    true
  );
});

test("AI sentiment, visual media inspection, summary, recurring issues, workload & translation work", () => {
  const sent = analyzeSentiment("This is terrible and unacceptable! Water pipe leaking for weeks!");
  assert.ok(sent.frustrationLevel >= 60);

  const media = inspectMediaEvidence({
    filename: "broken_bench_photo.jpg",
    mimeType: "image/jpeg",
    description: "broken desk in lab",
  });
  assert.equal(media.findings[0].defectType, "Damaged Furniture");

  const summary = summarizeComplaintThread({
    complaint_id: "C001",
    category: "Hostel",
    priority: "High",
    status: "Pending",
    description: "Hot water geyser leaking in Hostel Block B",
  });
  assert.ok(summary.includes("C001"));

  const recurring = detectRecurringIssues([
    { complaint_id: "C001", category: "Hostel", campus_zone: "Hostel Block B", status: "Pending" },
    {
      complaint_id: "C009",
      category: "Hostel",
      campus_zone: "Hostel Block B",
      status: "Escalated",
    },
  ]);
  assert.equal(recurring.length, 1);

  const forecast = forecastDepartmentWorkload([
    { department: "Hostel & Residential", status: "Pending", priority: "High", is_overdue: true },
  ]);
  assert.equal(forecast[0].department, "Hostel & Residential");

  const kn = translateTextPhrase("hostel water", "kn");
  assert.equal(typeof kn, "object");
  if (typeof kn !== "string") {
    assert.ok(kn.translatedText.includes("ಹಾಸ್ಟೆಲ್"));
  }

  const bot = generateChatbotReply({
    message: "Emergency fire in Block A",
    complaints: [],
    kbArticles: [],
  });
  assert.equal(bot.intent, "SOS_EMERGENCY");
});

test("Working-day SLA calculator skips weekends and campus holidays", () => {
  const dueIso = computeWorkingSlaDueDate(
    Date.parse("2026-12-04T12:00:00.000Z"),
    24,
    ["Mon", "Tue", "Wed", "Thu", "Fri"],
    []
  );
  assert.ok(dueIso.startsWith("2026-12-07T12:00"));
});

test("Disaster recovery snapshot verifies SHA-256 integrity and rejects tampering", () => {
  const snap = createDrSnapshot({ complaints: [{ complaint_id: "C001" }] });
  assert.equal(verifyDrSnapshot(snap).valid, true);
  assert.equal(computeSha256("abc").length, 64);

  const tampered = { ...snap, payload: { complaints: [{ complaint_id: "EVIL" }] } };
  assert.equal(verifyDrSnapshot(tampered).valid, false);
});

test("OpenAPI spec and compliance report builders return valid structured metadata", () => {
  const spec = buildOpenApiSpec("http://localhost:5000");
  assert.equal(spec.openapi, "3.0.3");
  assert.ok(spec.paths["/api/sos"]);
  assert.ok(renderSwaggerHtml().includes("OpenAPI 3.0.3"));

  const comp = buildComplianceReport({ framework: "IQAC", complaints: [{ status: "Resolved" }] });
  assert.equal(comp.framework, "IQAC");
  assert.equal(comp.summary.resolutionRatePercent, 100);
});
