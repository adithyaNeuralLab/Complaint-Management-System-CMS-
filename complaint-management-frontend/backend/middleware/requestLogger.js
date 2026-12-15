const crypto = require("crypto");
const { logger } = require("../utils/logger");

const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;

function resolveRequestId(req) {
  const incoming = req.headers["x-request-id"];
  if (typeof incoming === "string") {
    const trimmed = incoming.trim();
    if (SAFE_REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

function requestLoggerMiddleware(req, res, next) {
  const requestId = resolveRequestId(req);
  req.id = requestId;
  res.setHeader("X-Request-Id", requestId);

  req.log = logger.child({
    requestId,
    method: req.method,
    path: req.originalUrl || req.url,
  });

  const startNs = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    const logPayload = {
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      ip: req.ip || req.socket?.remoteAddress || "",
      userAgent: String(req.headers["user-agent"] || "").slice(0, 140),
      userId: req.user?.sub || undefined,
      userRole: req.user?.role || undefined,
    };

    if (res.statusCode >= 500) {
      req.log.error(logPayload, "HTTP request failed");
    } else if (res.statusCode >= 400) {
      req.log.warn(logPayload, "HTTP request rejected");
    } else {
      req.log.info(logPayload, "HTTP request completed");
    }
  });

  next();
}

module.exports = {
  requestLoggerMiddleware,
  resolveRequestId,
};
