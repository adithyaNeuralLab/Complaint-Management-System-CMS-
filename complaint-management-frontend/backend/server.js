const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");

const { connectDatabase, getDbStatus } = require("./config/db");
const { runSlaSweep, startSlaScheduler } = require("./services/slaService");
const { opsMetricsMiddleware } = require("./services/opsAndBackupService");
const { buildOpenApiSpec, renderSwaggerHtml } = require("./utils/openapi");
const { sanitizeMiddleware, createRateLimiter } = require("./utils/security");

const authRoutes = require("./routes/authRoutes");
const complaintRoutes = require("./routes/complaintRoutes");
const { router: aiAndUploadRoutes, UPLOAD_DIR } = require("./routes/aiAndUploadRoutes");
const kbAndNotificationRoutes = require("./routes/kbAndNotificationRoutes");
const adminRoutes = require("./routes/adminRoutes");
const governanceRoutes = require("./routes/governanceRoutes");

const app = express();
const PORT = Number(process.env.PORT) || 5000;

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

connectDatabase(runSlaSweep);
startSlaScheduler();

// ===============================
// STATIC STANDALONE CLIENT (OPTIONAL)
// ===============================

const CLIENT_DIR = [
  process.env.CLIENT_DIST_DIR,
  path.join(__dirname, "..", "client"),
  path.join(__dirname, "..", "dist"),
].find((dir) => dir && fs.existsSync(path.join(dir, "index.html")));

if (CLIENT_DIR) {
  app.use(express.static(CLIENT_DIR));
}

// ===============================
// HEALTH & MODULAR ROUTE MOUNTS
// ===============================

app.get("/api/info", (_req, res) => {
  const { connected } = getDbStatus();
  res.json({
    service: "Smart Complaint Management System & Grievance Platform",
    version: "4.0.0",
    status: "running",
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
    version: "4.0.0",
    status: "running",
    database: connected ? "connected" : "disconnected",
  });
});

app.get("/health", (_req, res) => {
  const { connected, error } = getDbStatus();
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "degraded",
    database: connected ? "connected" : "disconnected",
    uptimeSeconds: Math.round(process.uptime()),
    error: connected ? null : error,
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

app.use((err, _req, res, _next) => {
  if (err) {
    const status = err.message === "CORS origin not allowed" ? 403 : 400;
    return res.status(status).json({ message: err.message || "Request error" });
  }
  return res.status(500).json({ message: "Internal server error" });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
  });
}

module.exports = app;
