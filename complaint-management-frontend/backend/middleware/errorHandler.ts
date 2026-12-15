import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError, NotFoundError, type ErrorCode, type ErrorDetail } from "../utils/errors";
import { logger } from "../utils/logger";
import { formatZodIssues } from "./validate";

export interface NormalizedError {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details: ErrorDetail[];
  extraHeaders: Record<string, string>;
}

interface UnknownErrorShape {
  name?: string;
  message?: string;
  code?: string | number;
  status?: number;
  statusCode?: number;
  type?: string;
  field?: string;
  path?: string;
  retryAfterSeconds?: number;
  keyPattern?: Record<string, unknown>;
  keyValue?: Record<string, unknown>;
  errors?: Record<string, { message?: string; kind?: string }>;
}

export function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details || [],
      extraHeaders: err.retryAfterSeconds
        ? { "Retry-After": String(err.retryAfterSeconds) }
        : {},
    };
  }

  if (err instanceof ZodError) {
    const details = formatZodIssues(err.issues || [], "request");
    return {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: details[0]?.message || "Request validation failed",
      details,
      extraHeaders: {},
    };
  }

  const e = (err && typeof err === "object" ? err : {}) as UnknownErrorShape;

  if (e.message === "CORS origin not allowed") {
    return {
      statusCode: 403,
      code: "CORS_FORBIDDEN",
      message: "CORS origin not allowed",
      details: [],
      extraHeaders: {},
    };
  }

  if (e.name === "MulterError") {
    const statusCode = e.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    const uploadCode = `UPLOAD_${String(e.code || "ERROR")}` as ErrorCode;
    return {
      statusCode,
      code: uploadCode,
      message: e.message || "File upload rejected",
      details: e.field ? [{ field: e.field, message: e.message || "Upload error" }] : [],
      extraHeaders: {},
    };
  }

  if (e.type === "entity.parse.failed" || (err instanceof SyntaxError && e.status === 400)) {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "Malformed JSON request body",
      details: [],
      extraHeaders: {},
    };
  }

  if (e.name === "ValidationError" && e.errors && typeof e.errors === "object") {
    const details: ErrorDetail[] = Object.entries(e.errors).map(([field, val]) => ({
      field,
      message: val?.message || "Invalid value",
      code: val?.kind || "invalid",
    }));
    return {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: details[0]?.message || "Database validation failed",
      details,
      extraHeaders: {},
    };
  }

  if (e.name === "CastError") {
    return {
      statusCode: 400,
      code: "INVALID_IDENTIFIER",
      message: `Invalid identifier for field "${e.path || "id"}"`,
      details: [{ field: e.path || "id", message: e.message || "Invalid identifier" }],
      extraHeaders: {},
    };
  }

  if (e.code === 11000) {
    const fields = Object.keys(e.keyPattern || e.keyValue || {});
    return {
      statusCode: 409,
      code: "CONFLICT",
      message: fields.length
        ? `Duplicate value for ${fields.join(", ")}`
        : "Duplicate resource conflict",
      details: fields.map((field) => ({
        field,
        message: "Already exists",
        code: "duplicate_key",
      })),
      extraHeaders: {},
    };
  }

  if (e.name === "JsonWebTokenError" || e.name === "TokenExpiredError") {
    return {
      statusCode: 401,
      code: "AUTH_ERROR",
      message: "Invalid or expired token",
      details: [],
      extraHeaders: {},
    };
  }

  const isProd = process.env.NODE_ENV === "production";
  const statusCode =
    typeof e.statusCode === "number" && Number.isInteger(e.statusCode) && e.statusCode >= 400 && e.statusCode < 600
      ? e.statusCode
      : typeof e.status === "number" && Number.isInteger(e.status) && e.status >= 400 && e.status < 600
        ? e.status
        : 500;

  return {
    statusCode,
    code: statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
    message:
      statusCode >= 500 && isProd
        ? "Internal server error"
        : e.message || "Internal server error",
    details: [],
    extraHeaders: {},
  };
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const normalized = normalizeError(err);
  const log = req.log || logger;

  if (normalized.statusCode >= 500) {
    log.error(
      { err, code: normalized.code, statusCode: normalized.statusCode },
      normalized.message
    );
  } else {
    log.warn(
      { code: normalized.code, statusCode: normalized.statusCode, details: normalized.details },
      normalized.message
    );
  }

  for (const [k, v] of Object.entries(normalized.extraHeaders)) {
    res.setHeader(k, v);
  }

  if (res.headersSent) {
    return;
  }

  const responseBody: {
    success: false;
    code: ErrorCode;
    message: string;
    details: ErrorDetail[];
    retryAfterSeconds?: number;
  } = {
    success: false,
    code: normalized.code,
    message: normalized.message,
    details: normalized.details,
  };

  if (err instanceof AppError && err.retryAfterSeconds) {
    responseBody.retryAfterSeconds = err.retryAfterSeconds;
  }

  res.status(normalized.statusCode).json(responseBody);
}
