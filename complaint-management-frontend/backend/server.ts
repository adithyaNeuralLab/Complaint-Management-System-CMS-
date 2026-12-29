import fs from "fs";
import http, { type Server } from "http";
import path from "path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";

import { connectDatabase, disconnectDatabase, getDbStatus } from "./config/db";
import { runSlaSweep, startSlaScheduler, stopSlaScheduler } from "./services/slaService";
import { opsMetricsMiddleware } from "./services/opsAndBackupService";
import { buildOpenApiSpec, renderSwaggerHtml } from "./utils/openapi";
import { sanitizeMiddleware } from "./utils/security";
import { logger } from "./utils/logger";
import { closeAllSseClients, getActiveSseClientCount } from "./utils/notifications";
import { requestLoggerMiddleware } from "./middleware/requestLogger";
import { notFoundHandler, errorHandler } from "./middleware/errorHandler";

import authRoutes from "./routes/authRoutes";
import complaintRoutes from "./routes/complaintRoutes";
import { router as aiAndUploadRoutes, UPLOAD_DIR } from "./routes/aiAndUploadRoutes";
import kbAndNotificationRoutes from "./routes/kbAndNotificationRoutes";
import adminRoutes from "./routes/adminRoutes";
import governanceRoutes from "./routes/governanceRoutes";
import { router as triageRoutes } from "./routes/triageRoutes";
import notificationSystemRoutes from "./routes/notificationSystemRoutes";
import collabRoutes from "./routes/collabRoutes";
import feedbackRoutes from "./routes/feedbackRoutes";
import analyticsRoutes from "./routes/analyticsRoutes";
import securityRoutes from "./routes/securityRoutes";
import privacyRoutes from "./routes/privacyRoutes";
import campusServicesRoutes from "./routes/campusServicesRoutes";
import iotAssetRoutes from "./routes/iotAssetRoutes";
import integrationsRoutes from "./routes/integrationsRoutes";
import publicV1Routes from "./routes/publicV1Routes";
import mobileRoutes from "./routes/mobileRoutes";
import scaleRoutes from "./routes/scaleRoutes";
import releaseRoutes from "./routes/releaseRoutes";
import { openTelemetryTraceMiddleware } from "./utils/observability";
import {
  closeScaleRedis,
  createDistributedRateLimiter,
  initScaleRedis,
} from "./services/scale";
import { startErpSyncScheduler, stopErpSyncScheduler } from "./services/integrations";
import {
  renderPrometheusMetrics,
  startScheduledReportsCron,
  stopScheduledReportsCron,
} from "./services/analytics";
import {
  ipAccessControlMiddleware,
  securityHeadersAndCspMiddleware,
  startRetentionPurgeCron,
  stopRetentionPurgeCron,
} from "./services/security";
import {
  closeNotificationQueue,
  initNotificationQueue,
  startDigestScheduler,
  stopDigestScheduler,
} from "./services/notifications";
import { attachSocketServer, closeSocketServer } from "./services/collab";

export interface ShutdownHandlerOptions {
  server?: Pick<Server, "close"> | null;
  closeDb?: () => Promise<void>;
  closeSse?: () => number;
  stopScheduler?: () => void;
  closeQueue?: () => Promise<void>;
  closeSocket?: () => Promise<void>;
  timeoutMs?: number;
  exitFn?: (code: number) => void;
}

export interface HardenedExpressApp extends Express {
  createShutdownHandler: (opts?: ShutdownHandlerOptions) => (signal?: string) => Promise<void>;
  setShuttingDown: (value: boolean) => void;
}

const app = express() as HardenedExpressApp;
const PORT = Number(process.env.PORT) || 5000;
const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10_000;

let isShuttingDown = false;
let httpServer: Server | null = null;

// ===============================
// GLOBAL MIDDLEWARE & SECURITY HEADERS
// ===============================

app.disable("x-powered-by");

app.use(securityHeadersAndCspMiddleware);

app.use(openTelemetryTraceMiddleware);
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
    exposedHeaders: [
      "X-Request-Id",
      "X-Trace-Id",
      "traceparent",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
    ],
    credentials: false,
  })
);
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8");
    },
  })
);
app.use(opsMetricsMiddleware);
app.use(ipAccessControlMiddleware);
app.use(sanitizeMiddleware);
app.use(
  createDistributedRateLimiter({
    namespace: "global",
    windowMs: 60_000,
    max: Math.max(1, Number(process.env.RATE_LIMIT_MAX || 300)),
  })
);

app.use(
  "/uploads",
  (_req: Request, res: Response, next: NextFunction) => {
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
  initNotificationQueue();
  startDigestScheduler();
  startScheduledReportsCron();
  startRetentionPurgeCron();
  startErpSyncScheduler();
  initScaleRedis();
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
]
  .filter((dir): dir is string => Boolean(dir))
  .find((dir) => fs.existsSync(path.join(dir, "index.html")));

if (CLIENT_DIR) {
  app.use(express.static(CLIENT_DIR));
}

// ===============================
// HEALTH PROBES & MODULAR ROUTE MOUNTS
// ===============================

app.get("/api/info", (_req: Request, res: Response) => {
  const { connected } = getDbStatus();
  res.json({
    service: "Smart Complaint Management System & Grievance Platform",
    version: "5.0.0",
    status: isShuttingDown ? "draining" : "running",
    database: connected ? "connected" : "disconnected",
  });
});

app.get("/", (req: Request, res: Response) => {
  if (CLIENT_DIR && !req.headers.accept?.includes("application/json")) {
    res.sendFile(path.join(CLIENT_DIR, "index.html"));
    return;
  }
  const { connected } = getDbStatus();
  res.json({
    service: "Smart Complaint Management System & Grievance Platform",
    version: "5.0.0",
    status: isShuttingDown ? "draining" : "running",
    database: connected ? "connected" : "disconnected",
  });
});

// Kubernetes / Docker Liveness Probe — confirms the Node process & event loop are alive
app.get("/api/health/live", (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  res.status(200).json({
    status: "alive",
    service: "campus-cms-backend",
    version: "5.0.0",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    memoryMb: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
    },
  });
});

// Kubernetes / Docker Readiness Probe — verifies MongoDB connectivity and non-draining state
app.get("/api/health/ready", (_req: Request, res: Response) => {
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
    error: ready
      ? null
      : isShuttingDown
        ? "Server is shutting down"
        : error || "MongoDB not connected",
  });
});

// Legacy combined health endpoint kept for backwards compatibility
app.get("/health", (_req: Request, res: Response) => {
  const { connected, error } = getDbStatus();
  const ok = connected && !isShuttingDown;
  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    database: connected ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime()),
    error: ok ? null : isShuttingDown ? "Server is shutting down" : error,
  });
});

app.get("/api/docs/openapi.json", (req: Request, res: Response) => {
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  res.json(buildOpenApiSpec(baseUrl));
});

app.get("/api/docs", (_req: Request, res: Response) => {
  res.setHeader("Content-Security-Policy", "default-src 'self' 'unsafe-inline'");
  res.type("html").send(renderSwaggerHtml("/api/docs/openapi.json"));
});

app.get("/metrics", async (_req: Request, res: Response) => {
  const payload = await renderPrometheusMetrics();
  res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(payload);
});

app.use("/api/auth", authRoutes);
app.use("/complaints", complaintRoutes);
app.use("/api/complaints", complaintRoutes);
app.use("/api", aiAndUploadRoutes);
app.use("/api/notifications", notificationSystemRoutes);
app.use("/api", kbAndNotificationRoutes);
app.use("/api", adminRoutes);
app.use("/api", governanceRoutes);
app.use("/api/triage", triageRoutes);
app.use("/api/collab", collabRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/privacy", privacyRoutes);
// Android App Links & iOS Universal Links verification files
app.get("/.well-known/assetlinks.json", (_req: Request, res: Response) => {
  const sha256Cert =
    process.env.ANDROID_SHA256_CERT_FINGERPRINT ||
    "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
  res.json([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: "edu.campus.cms",
        sha256_cert_fingerprints: [sha256Cert],
      },
    },
  ]);
});

app.get("/.well-known/apple-app-site-association", (_req: Request, res: Response) => {
  const teamId = process.env.APPLE_TEAM_ID || "TEAMID1234";
  res.type("application/json").json({
    applinks: {
      apps: [],
      details: [
        {
          appID: `${teamId}.edu.campus.cms`,
          paths: ["/ticket/*", "/sos", "/share", "/facility/*"],
        },
      ],
    },
  });
});

app.use("/api/campus-services", campusServicesRoutes);
app.use("/api/iot", iotAssetRoutes);
app.use("/api/integrations", integrationsRoutes);
app.use("/api/v1", publicV1Routes);
app.use("/api/mobile", mobileRoutes);
app.use("/api/scale", scaleRoutes);
app.use("/api/release", releaseRoutes);

// SPA fallback for standalone client bundle
if (CLIENT_DIR) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === "GET" &&
      !req.path.startsWith("/api/") &&
      !req.path.startsWith("/complaints") &&
      !req.path.startsWith("/uploads") &&
      !req.path.startsWith("/health") &&
      !req.path.startsWith("/metrics")
    ) {
      res.sendFile(path.join(CLIENT_DIR, "index.html"));
      return;
    }
    next();
  });
}

app.use("/api", notFoundHandler);
app.use(errorHandler);

// ===============================
// GRACEFUL SHUTDOWN (SIGTERM / SIGINT)
// ===============================

export function createShutdownHandler({
  server = httpServer,
  closeDb = disconnectDatabase,
  closeSse = closeAllSseClients,
  stopScheduler = () => {
    stopSlaScheduler();
    stopDigestScheduler();
    stopScheduledReportsCron();
    stopRetentionPurgeCron();
    stopErpSyncScheduler();
  },
  closeQueue = closeNotificationQueue,
  closeSocket = closeSocketServer,
  timeoutMs = SHUTDOWN_TIMEOUT_MS,
  exitFn = (code: number) => process.exit(code),
}: ShutdownHandlerOptions = {}): (signal?: string) => Promise<void> {
  let shutdownPromise: Promise<void> | null = null;

  return async function handleShutdown(signal = "SIGTERM"): Promise<void> {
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
        await closeSocket();
        await closeQueue();
        await closeScaleRedis();
        const closedSse = closeSse();
        logger.info({ closedSse }, "Closed active SSE clients");

        if (server && typeof server.close === "function") {
          await new Promise<void>((resolve, reject) => {
            server.close((err?: Error) => (err ? reject(err) : resolve()));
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
  httpServer = http.createServer(app);
  attachSocketServer(httpServer, allowedCorsOrigins);
  httpServer.listen(PORT, () => {
    logger.info(
      { port: PORT, url: `http://localhost:${PORT}`, realtime: "socket.io+sse" },
      "Backend server running"
    );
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
app.setShuttingDown = (value: boolean) => {
  isShuttingDown = Boolean(value);
};

export default app;
