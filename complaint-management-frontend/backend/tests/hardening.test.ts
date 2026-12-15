import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import express from "express";

import {
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  type AppError,
} from "../utils/errors";
import { createLogger } from "../utils/logger";
import { requestLoggerMiddleware, resolveRequestId } from "../middleware/requestLogger";
import { validate } from "../middleware/validate";
import { errorHandler, notFoundHandler, normalizeError } from "../middleware/errorHandler";
import { loginSchema, registerSchema, ssoSchema } from "../schemas/authSchemas";
import {
  createComplaintSchema,
  listComplaintsQuerySchema,
  bulkStatusSchema,
} from "../schemas/complaintSchemas";
import { translateSchema } from "../schemas/aiAndUploadSchemas";
import { createKbSchema, kbIdParamsSchema } from "../schemas/kbAndNotificationSchemas";
import { updateConfigSchema } from "../schemas/adminSchemas";
import {
  triggerSosSchema,
  parentTrackQuerySchema,
  createAppointmentSchema,
  createAssetSchema,
  createBudgetSchema,
  createCampusSchema,
  drRestoreSchema,
} from "../schemas/governanceSchemas";
import {
  registerSseClient,
  closeAllSseClients,
  getActiveSseClientCount,
} from "../utils/notifications";
import { buildOpenApiSpec } from "../utils/openapi";

// ===============================
// 1. CUSTOM ERROR CLASSES & CENTRALIZED ERROR HANDLER
// ===============================

test("Custom error classes map to expected HTTP status codes and structured JSON format", () => {
  const cases: Array<[AppError, number, string]> = [
    [
      new ValidationError("Bad input", [{ field: "body.email", message: "Invalid" }]),
      400,
      "VALIDATION_ERROR",
    ],
    [new AuthError("Token expired"), 401, "AUTH_ERROR"],
    [new ForbiddenError("Admin only"), 403, "FORBIDDEN"],
    [new NotFoundError("Ticket C999 missing"), 404, "NOT_FOUND"],
    [new ConflictError("Duplicate email"), 409, "CONFLICT"],
  ];

  for (const [err, expectedStatus, expectedCode] of cases) {
    const normalized = normalizeError(err);
    assert.equal(normalized.statusCode, expectedStatus);
    assert.equal(normalized.code, expectedCode);
    assert.ok(Array.isArray(normalized.details));
  }
});

test("Centralized errorHandler emits {success:false, code, message, details[]} and X-Request-Id", async (t) => {
  const miniApp = express();
  miniApp.use(requestLoggerMiddleware);
  miniApp.use(express.json());

  miniApp.post("/validate-test", validate(registerSchema), (_req, res) => {
    res.status(201).json({ ok: true });
  });
  miniApp.get("/conflict-test", () => {
    throw new ConflictError("Email already taken", [
      { field: "body.email", message: "Duplicate" },
    ]);
  });
  miniApp.get("/query-test", validate(listComplaintsQuerySchema), (req, res) => {
    res.json({ order: req.query.order || "asc" });
  });
  miniApp.use(notFoundHandler);
  miniApp.use(errorHandler);

  const server = http.createServer(miniApp);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const valRes = await fetch(`${baseUrl}/validate-test`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Request-Id": "req-hardening-001",
    },
    body: JSON.stringify({ name: "", email: "not-an-email", password: "123" }),
  });
  assert.equal(valRes.status, 400);
  assert.equal(valRes.headers.get("x-request-id"), "req-hardening-001");
  const valBody = (await valRes.json()) as {
    success: boolean;
    code: string;
    details: unknown[];
  };
  assert.equal(valBody.success, false);
  assert.equal(valBody.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(valBody.details) && valBody.details.length >= 2);

  const confRes = await fetch(`${baseUrl}/conflict-test`);
  assert.equal(confRes.status, 409);
  assert.ok(confRes.headers.get("x-request-id"));
  const confBody = await confRes.json();
  assert.deepEqual(confBody, {
    success: false,
    code: "CONFLICT",
    message: "Email already taken",
    details: [{ field: "body.email", message: "Duplicate" }],
  });

  const okQuery = await fetch(`${baseUrl}/query-test?order=desc`);
  assert.equal(okQuery.status, 200);
  assert.equal(((await okQuery.json()) as { order: string }).order, "desc");

  const badQuery = await fetch(`${baseUrl}/query-test?order=sideways`);
  assert.equal(badQuery.status, 400);
  const badQueryBody = (await badQuery.json()) as { success: boolean; code: string };
  assert.equal(badQueryBody.success, false);
  assert.equal(badQueryBody.code, "VALIDATION_ERROR");

  const nfRes = await fetch(`${baseUrl}/does-not-exist`);
  assert.equal(nfRes.status, 404);
  const nfBody = (await nfRes.json()) as { success: boolean; code: string };
  assert.equal(nfBody.success, false);
  assert.equal(nfBody.code, "NOT_FOUND");
});

// ===============================
// 2. ZOD ROUTE SCHEMAS COVERAGE (ALL 6 ROUTE MODULES)
// ===============================

test("Zod schemas validate auth, complaint, AI, KB, admin SSRF, and governance constraints", () => {
  assert.equal(
    loginSchema.body.safeParse({ email: "user@campus.edu", password: "secret" }).success,
    true
  );
  assert.equal(
    ssoSchema.body.safeParse({ provider: "github", email: "user@campus.edu" }).success,
    false
  );

  assert.equal(
    createComplaintSchema.body.safeParse({
      description: "Hostel hot water geyser broken on 3rd floor",
      urgency: 4,
      severity: 4,
      impact: 3,
    }).success,
    true
  );
  assert.equal(createComplaintSchema.body.safeParse({ description: "abc" }).success, false);

  assert.equal(
    bulkStatusSchema.body.safeParse({ complaint_ids: ["C001"], status: "Resolved" }).success,
    true
  );
  assert.equal(
    bulkStatusSchema.body.safeParse({ complaint_ids: [], status: "Invalid" }).success,
    false
  );

  assert.equal(translateSchema.body.safeParse({ text: "water", targetLang: "ta" }).success, true);
  assert.equal(translateSchema.body.safeParse({ text: "water", targetLang: "xx" }).success, false);

  assert.equal(
    createKbSchema.body.safeParse({ title: "Wi-Fi Reset", summary: "Restart router" }).success,
    true
  );
  assert.equal(kbIdParamsSchema.params.safeParse({ id: "not-an-object-id" }).success, false);
  assert.equal(
    kbIdParamsSchema.params.safeParse({ id: "507f1f77bcf86cd799439011" }).success,
    true
  );

  assert.equal(
    updateConfigSchema.body.safeParse({
      notificationChannels: { emailWebhookUrl: "https://127.0.0.1/hook" },
    }).success,
    false
  );
  assert.equal(
    updateConfigSchema.body.safeParse({
      notificationChannels: { emailWebhookUrl: "https://hooks.campus-alerts.example.com/notify" },
    }).success,
    true
  );

  // Governance schemas (Phase 5)
  assert.equal(triggerSosSchema.body.safeParse({ location: "Hostel Block A" }).success, true);
  assert.equal(
    parentTrackQuerySchema.query.safeParse({ ticketId: "C001", accessCode: "PAR-1234" }).success,
    true
  );
  assert.equal(parentTrackQuerySchema.query.safeParse({ ticketId: "C001" }).success, false);
  assert.equal(
    createAppointmentSchema.body.safeParse({
      officerName: "Dr. Rao",
      scheduledDate: "2026-12-20",
      timeSlot: "10:00 AM",
    }).success,
    true
  );
  assert.equal(
    createAssetSchema.body.safeParse({
      assetCode: "AST-101",
      name: "Projector",
      location: "Room 302",
    }).success,
    true
  );
  assert.equal(createBudgetSchema.body.safeParse({ department: "IT & Network Services" }).success, true);
  assert.equal(createCampusSchema.body.safeParse({ campusId: "BLR-2", name: "North" }).success, true);
  assert.equal(
    drRestoreSchema.body.safeParse({ checksumSha256: "abc123", payload: { complaints: [] } }).success,
    true
  );
});

// ===============================
// 3. PINO STRUCTURED LOGGING & REDACTION
// ===============================

test("Pino structured JSON logger redacts passwords, tokens, and authorization headers", () => {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer | string, _enc, cb) {
      lines.push(chunk.toString("utf8"));
      cb();
    },
  });

  const streamLogger = createLogger({ level: "info" }, sink);
  streamLogger.info(
    {
      requestId: "req-123",
      password: "SuperSecretPassword!",
      accessToken: "jwt.access.secret",
      refreshToken: "jwt.refresh.secret",
      headers: { authorization: "Bearer my-secret-token" },
      body: { otpCode: "123456", email: "student@campus.edu" },
    },
    "Login attempt"
  );

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]) as {
    msg: string;
    requestId: string;
    password: string;
    accessToken: string;
    refreshToken: string;
    headers: { authorization: string };
    body: { otpCode: string; email: string };
  };
  assert.equal(parsed.msg, "Login attempt");
  assert.equal(parsed.requestId, "req-123");
  assert.equal(parsed.password, "[REDACTED]");
  assert.equal(parsed.accessToken, "[REDACTED]");
  assert.equal(parsed.refreshToken, "[REDACTED]");
  assert.equal(parsed.headers.authorization, "[REDACTED]");
  assert.equal(parsed.body.otpCode, "[REDACTED]");
  assert.equal(parsed.body.email, "student@campus.edu");
});

test("resolveRequestId accepts safe caller IDs and replaces unsafe headers with UUID", () => {
  assert.equal(
    resolveRequestId({ headers: { "x-request-id": "trace_abc-123.9" } }),
    "trace_abc-123.9"
  );
  const generated = resolveRequestId({ headers: { "x-request-id": "<script>bad\r\n" } });
  assert.match(generated, /^[0-9a-f-]{36}$/i);
});

// ===============================
// 4. HEALTH PROBES, SSE DRAIN & GRACEFUL SHUTDOWN
// ===============================

test("SSE client registry closes active streams cleanly during shutdown", () => {
  const written: string[] = [];
  let ended = false;
  let closeCb: (() => void) | null = null;

  const fakeReq = {
    on(evt: string, cb: () => void) {
      if (evt === "close") closeCb = cb;
    },
  };
  const fakeRes = {
    writeHead() {},
    write(chunk: string) {
      written.push(chunk);
    },
    end() {
      ended = true;
    },
  };

  registerSseClient(fakeReq, fakeRes);
  assert.ok(getActiveSseClientCount() >= 1);

  const closedCount = closeAllSseClients();
  assert.ok(closedCount >= 1);
  assert.equal(getActiveSseClientCount(), 0);
  assert.equal(ended, true);
  assert.ok(written.some((chunk) => chunk.includes("event: shutdown")));
  assert.equal(typeof closeCb, "function");
});

test("Health probes (/api/health/live & /api/health/ready) and graceful shutdown work cleanly", async (t) => {
  process.env.SKIP_AUTO_DB_CONNECT = "true";
  const { default: app } = await import("../server");

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => {
    app.setShuttingDown(false);
    if (server.listening) {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }
    return undefined;
  });

  const liveRes = await fetch(`${baseUrl}/api/health/live`);
  assert.equal(liveRes.status, 200);
  const liveBody = (await liveRes.json()) as { status: string };
  assert.equal(liveBody.status, "alive");
  assert.ok(liveRes.headers.get("x-request-id"));

  app.setShuttingDown(true);
  const drainingReady = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(drainingReady.status, 503);
  const drainingBody = (await drainingReady.json()) as {
    status: string;
    checks: { shuttingDown: boolean };
  };
  assert.equal(drainingBody.status, "not_ready");
  assert.equal(drainingBody.checks.shuttingDown, true);
  app.setShuttingDown(false);

  const callOrder: string[] = [];
  let exitCode: number | null = null;
  const shutdown = app.createShutdownHandler({
    server,
    stopScheduler: () => {
      callOrder.push("scheduler");
    },
    closeSse: () => {
      callOrder.push("sse");
      return 0;
    },
    closeDb: async () => {
      callOrder.push("db");
    },
    exitFn: (code: number) => {
      exitCode = code;
    },
  });

  await shutdown("SIGTERM");
  await shutdown("SIGINT");

  assert.deepEqual(callOrder, ["scheduler", "sse", "db"]);
  assert.equal(exitCode, 0);
  assert.equal(server.listening, false);
});

test("OpenAPI specification documents health probes and ErrorResponse contract", () => {
  const spec = buildOpenApiSpec("http://localhost:5000");
  assert.ok(spec.paths["/api/health/live"]);
  assert.ok(spec.paths["/api/health/ready"]);
  assert.ok(spec.components.schemas.ErrorResponse);
  assert.ok(spec.components.headers.XRequestId);
});
