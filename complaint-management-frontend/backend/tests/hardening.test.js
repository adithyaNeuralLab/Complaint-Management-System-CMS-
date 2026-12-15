const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Writable } = require("node:stream");
const express = require("express");

const {
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
} = require("../utils/errors");
const { createLogger } = require("../utils/logger");
const { requestLoggerMiddleware, resolveRequestId } = require("../middleware/requestLogger");
const { validate } = require("../middleware/validate");
const { errorHandler, notFoundHandler, normalizeError } = require("../middleware/errorHandler");
const { loginSchema, registerSchema, ssoSchema } = require("../schemas/authSchemas");
const { createComplaintSchema, listComplaintsQuerySchema, bulkStatusSchema } = require("../schemas/complaintSchemas");
const { translateSchema } = require("../schemas/aiAndUploadSchemas");
const { createKbSchema, kbIdParamsSchema } = require("../schemas/kbAndNotificationSchemas");
const { updateConfigSchema } = require("../schemas/adminSchemas");
const {
  registerSseClient,
  closeAllSseClients,
  getActiveSseClientCount,
} = require("../utils/notifications");
const { buildOpenApiSpec } = require("../utils/openapi");

// ===============================
// 1. CUSTOM ERROR CLASSES & CENTRALIZED ERROR HANDLER
// ===============================

test("Custom error classes map to expected HTTP status codes and structured JSON format", () => {
  const cases = [
    [new ValidationError("Bad input", [{ field: "body.email", message: "Invalid" }]), 400, "VALIDATION_ERROR"],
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
    throw new ConflictError("Email already taken", [{ field: "body.email", message: "Duplicate" }]);
  });
  miniApp.get("/query-test", validate(listComplaintsQuerySchema), (req, res) => {
    res.json({ order: req.query.order || "asc" });
  });
  miniApp.use(notFoundHandler);
  miniApp.use(errorHandler);

  const server = http.createServer(miniApp);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Zod validation failure + custom X-Request-Id echo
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
  const valBody = await valRes.json();
  assert.equal(valBody.success, false);
  assert.equal(valBody.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(valBody.details) && valBody.details.length >= 2);

  // ConflictError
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

  // Express 5 query validation (valid + invalid)
  const okQuery = await fetch(`${baseUrl}/query-test?order=desc`);
  assert.equal(okQuery.status, 200);
  assert.equal((await okQuery.json()).order, "desc");

  const badQuery = await fetch(`${baseUrl}/query-test?order=sideways`);
  assert.equal(badQuery.status, 400);
  const badQueryBody = await badQuery.json();
  assert.equal(badQueryBody.success, false);
  assert.equal(badQueryBody.code, "VALIDATION_ERROR");

  // Unknown route -> 404 NotFoundError
  const nfRes = await fetch(`${baseUrl}/does-not-exist`);
  assert.equal(nfRes.status, 404);
  const nfBody = await nfRes.json();
  assert.equal(nfBody.success, false);
  assert.equal(nfBody.code, "NOT_FOUND");
});

// ===============================
// 2. ZOD ROUTE SCHEMAS COVERAGE
// ===============================

test("Zod schemas validate auth, complaint, AI, KB, and admin SSRF constraints", () => {
  assert.equal(loginSchema.body.safeParse({ email: "user@campus.edu", password: "secret" }).success, true);
  assert.equal(ssoSchema.body.safeParse({ provider: "github", email: "user@campus.edu" }).success, false);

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

  assert.equal(createKbSchema.body.safeParse({ title: "Wi-Fi Reset", summary: "Restart router" }).success, true);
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
});

// ===============================
// 3. PINO STRUCTURED LOGGING & REDACTION
// ===============================

test("Pino structured JSON logger redacts passwords, tokens, and authorization headers", () => {
  const lines = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString("utf8"));
      cb();
    },
  });

  const testLogger = createLogger({ level: "info" });
  // Attach destination stream via pino directly through createLogger override pattern
  const pino = require("pino");
  const { REDACT_PATHS } = require("../utils/logger");
  const streamLogger = pino(
    {
      level: "info",
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
    },
    sink
  );

  assert.ok(testLogger);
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
  const parsed = JSON.parse(lines[0]);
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
  assert.equal(resolveRequestId({ headers: { "x-request-id": "trace_abc-123.9" } }), "trace_abc-123.9");
  const generated = resolveRequestId({ headers: { "x-request-id": "<script>bad\r\n" } });
  assert.match(generated, /^[0-9a-f-]{36}$/i);
});

// ===============================
// 4. HEALTH PROBES, SSE DRAIN & GRACEFUL SHUTDOWN
// ===============================

test("SSE client registry closes active streams cleanly during shutdown", () => {
  const written = [];
  let ended = false;
  let closeCb = null;

  const fakeReq = {
    on(evt, cb) {
      if (evt === "close") closeCb = cb;
    },
  };
  const fakeRes = {
    writeHead() {},
    write(chunk) {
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
  const app = require("../server");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => {
    app.setShuttingDown(false);
    if (server.listening) {
      return new Promise((resolve) => server.close(resolve));
    }
    return undefined;
  });

  // Liveness always returns 200
  const liveRes = await fetch(`${baseUrl}/api/health/live`);
  assert.equal(liveRes.status, 200);
  const liveBody = await liveRes.json();
  assert.equal(liveBody.status, "alive");
  assert.ok(liveRes.headers.get("x-request-id"));

  // Readiness reflects DB + draining state
  app.setShuttingDown(true);
  const drainingReady = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(drainingReady.status, 503);
  const drainingBody = await drainingReady.json();
  assert.equal(drainingBody.status, "not_ready");
  assert.equal(drainingBody.checks.shuttingDown, true);
  app.setShuttingDown(false);

  // Graceful shutdown orchestrator closes scheduler, SSE, HTTP server, and DB in order
  const callOrder = [];
  let exitCode = null;
  const shutdown = app.createShutdownHandler({
    server,
    stopScheduler: () => callOrder.push("scheduler"),
    closeSse: () => {
      callOrder.push("sse");
      return 0;
    },
    closeDb: async () => {
      callOrder.push("db");
    },
    exitFn: (code) => {
      exitCode = code;
    },
  });

  await shutdown("SIGTERM");
  // Duplicate call should be ignored cleanly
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
