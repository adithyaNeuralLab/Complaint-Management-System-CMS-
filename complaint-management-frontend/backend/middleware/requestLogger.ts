import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import type { Logger } from "pino";
import { logger } from "../utils/logger";
import type { AccessTokenClaims } from "../utils/security";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id?: string;
      log?: Logger;
      user?: AccessTokenClaims | null;
    }
  }
}

const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;

export function resolveRequestId(req: Pick<Request, "headers">): string {
  const incoming = req.headers["x-request-id"];
  if (typeof incoming === "string") {
    const trimmed = incoming.trim();
    if (SAFE_REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = resolveRequestId(req);
  req.id = requestId;
  res.setHeader("X-Request-Id", requestId);

  const reqLog = logger.child({
    requestId,
    method: req.method,
    path: req.originalUrl || req.url,
  });
  req.log = reqLog;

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
      reqLog.error(logPayload, "HTTP request failed");
    } else if (res.statusCode >= 400) {
      reqLog.warn(logPayload, "HTTP request rejected");
    } else {
      reqLog.info(logPayload, "HTTP request completed");
    }
  });

  next();
}
