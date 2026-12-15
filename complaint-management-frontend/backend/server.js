const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");

const { connectDatabase, disconnectDatabase, getDbStatus } = require("./config/db");
const { runSlaSweep, startSlaScheduler, stopSlaScheduler } = require("./services/slaService");
const { opsMetricsMiddleware } = require("./services/opsAndBackupService");
const { buildOpenApiSpec, renderSwaggerHtml } = require("./utils/openapi");
const { sanitizeMiddleware, createRateLimiter } = require("./utils/security");
const { logger } = require("./utils/logger");
const { closeAllSseClients, getActiveSseClientCount } = require("./utils/notifications");
const { requestLoggerMiddleware } = require("./middleware/requestLogger");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");

const authRoutes = require("./routes/authRoutes");
const complaintRoutes = require("./routes/complaintRoutes");
const { router: aiAndUploadRoutes, UPLOAD_DIR } = require("./routes/aiAndUploadRoutes");
const kbAndNotificationRoutes = require("./routes/kbAndNotificationRoutes");
const adminRoutes = require("./routes/adminRoutes");
const governanceRoutes = require("./routes/governanceRoutes");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000;

let isShuttingDown = false;
let httpServer = null;

// ===============================
// GLOBAL MIDDLEWARE & SECURITY HEADERS
// ===============================

app.disable("x-powered-by");

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  next();
});

app.use(requestLoggerMiddleware);

const allowedCorsOrigins = new Set(
  (
    process.env.CORS_ORIGINS ||
    "http://localhost:5173,http://localhost:4173,http://localhost:5000,http://127.0.0.1:5173,http://127.0.0.1:4173,http://127.0.0.1:5000"
  )
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedCorsOrigins.has(origin)) {
        return cb(null, true);
      }
      return cb(new Error("CORS origin not allowed"));
    },
    exposedHeaders: ["X-Request-Id"],
    credentials: false,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(opsMetricsMiddleware);
app.use(sanitizeMiddleware);
app.use(createRateLimiter({ windowMs: 60_000, max: 300 }));

app.use(
  "/uploads",
  (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Content-Disposition", "attachment");
    next();
  },
  express.static(UPLOAD_DIR)
);

// ===============================
// DATABASE & SLA SCHEDULER
// ===============================

if (process.env.SKIP_AUTO_DB_CONNECT !== "true") {
  connectDatabase(runSlaSweep);
  startSlaScheduler();
}

// ===============================
// STATIC STANDALONE CLIENT (OPTIONAL)
// ===============================

const backendRoot =
  path.basename(__dirname) === "dist" ? path.resolve(__dirname, "..") : __dirname;

const CLIENT_DIR = [
  process.env.CLIENT_DIST_DIR,
  path.join(backendRoot, "..", "client"),
  path.join(backendRoot, "..", "dist"),
].find((dir) => dir && fs.existsSync(path.join(dir, "index.html")));

if (CLIENT_DIR) {
  app.use(express.static(CLIENT_DIR));
}

// ===============================
// HEALTH PROBES & MODULAR ROUTE MOUNTS
// ===============================

app.get("/api/info", (_req, res) => {
  const { connected } = getDbStatus();
  res.json({
    service: "Smart Complaint Management System & Grievance Platform",
    version: "4.1.0",
    status: isShuttingDown ? "draining" : "running",
    database: connected ? "connected" : "disconnected",
  });
});

app.get("/", (req, res) => {
  if (CLIENT_DIR && !req.headers.accept?.includes("application/json")) {
    return res.sendFile(path.join(CLIENT_DIR, "index.html"));
  }
  const { connected } = getDbStatus();
  return res.json({
    service: "Smart Complaint Management System & Grievance Platform",
    version: "4.1.0",
    status: isShuttingDown ? "draining" : "running",
    database: connected ? "connected" : "disconnected",
  });
});

// Kubernetes / Docker Liveness Probe — confirms the Node process & event loop are alive
app.get("/api/health/live", (_req, res) => {
  const mem = process.memoryUsage();
  res.status(200).json({
    status: "alive",
    service: "campus-cms-backend",
    version: "4.1.0",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    memoryMb: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
    },
  });
});

// Kubernetes / Docker Readiness Probe — verifies MongoDB connectivity and non-draining state
app.get("/api/health/ready", (_req, res) => {
  const { connected, error } = getDbStatus();
  const ready = connected && !isShuttingDown;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    checks: {
      database: connected ? "connected" : "disconnected",
      shuttingDown: isShuttingDown,
      activeSseClients: getActiveSseClientCount(),
    },
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    error: ready ? null : isShuttingDown ? "Server is shutting down" : error || "MongoDB not connected",
  });
});

// Legacy combined health endpoint kept for backwards compatibility
app.get("/health", (_req, res) => {
  const { connected, error } = getDbStatus();
  const ok = connected && !isShuttingDown;
  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    database: connected ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime()),
    error: ok ? null : isShuttingDown ? "Server is shutting down" : error,
  });
});

app.get("/api/docs/openapi.json", (req, res) => {
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  res.json(buildOpenApiSpec(baseUrl));
});

app.get("/api/docs", (_req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'self' 'unsafe-inline'");
  res.type("html").send(renderSwaggerHtml("/api/docs/openapi.json"));
});

app.use("/api/auth", authRoutes);
app.use("/complaints", complaintRoutes);
app.use("/api/complaints", complaintRoutes);
app.use("/api", aiAndUploadRoutes);
app.use("/api", kbAndNotificationRoutes);
app.use("/api", adminRoutes);
app.use("/api", governanceRoutes);

// SPA fallback for standalone client bundle
if (CLIENT_DIR) {
  app.use((req, res, next) => {
    if (
      req.method === "GET" &&
      !req.path.startsWith("/api/") &&
      !req.path.startsWith("/complaints") &&
      !req.path.startsWith("/uploads") &&
      !req.path.startsWith("/health")
    ) {
      return res.sendFile(path.join(CLIENT_DIR, "index.html"));
    }
    return next();
  });
}

app.use("/api", notFoundHandler);
app.use(errorHandler);

// ===============================
// GRACEFUL SHUTDOWN (SIGTERM / SIGINT)
// ===============================

function createShutdownHandler({
  server = httpServer,
  closeDb = disconnectDatabase,
  closeSse = closeAllSseClients,
  stopScheduler = stopSlaScheduler,
  timeoutMs = SHUTDOWN_TIMEOUT_MS,
  exitFn = (code) => process.exit(code),
} = {}) {
  let shutdownPromise = null;

  return async function handleShutdown(signal = "SIGTERM") {
    if (shutdownPromise) {
      logger.warn({ signal }, "Shutdown already in progress; ignoring duplicate signal");
      return shutdownPromise;
    }

    isShuttingDown = true;
    logger.info({ signal }, "Graceful shutdown initiated");

    shutdownPromise = (async () => {
      const forceTimer = setTimeout(() => {
        logger.error({ signal, timeoutMs }, "Graceful shutdown timed out; forcing exit");
        exitFn(1);
      }, timeoutMs);
      if (typeof forceTimer.unref === "function") forceTimer.unref();

      try {
        stopScheduler();
        const closedSse = closeSse();
        logger.info({ closedSse }, "Closed active SSE clients");

        if (server && typeof server.close === "function") {
          await new Promise((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
          });
          logger.info("HTTP server stopped accepting new connections");
        }

        await closeDb();
        clearTimeout(forceTimer);
        logger.info({ signal }, "Graceful shutdown complete");
        exitFn(0);
      } catch (err) {
        clearTimeout(forceTimer);
        logger.error({ err, signal }, "Error during graceful shutdown");
        exitFn(1);
      }
    })();

    return shutdownPromise;
  };
}

if (require.main === module) {
  httpServer = app.listen(PORT, () => {
    logger.info({ port: PORT, url: `http://localhost:${PORT}` }, "Backend server running");
  });

  const shutdown = createShutdownHandler({ server: httpServer });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

app.createShutdownHandler = createShutdownHandler;
app.setShuttingDown = (value) => {
  isShuttingDown = Boolean(value);
};

module.exports = app;
