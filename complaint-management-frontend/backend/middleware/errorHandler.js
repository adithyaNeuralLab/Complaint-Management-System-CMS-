const { ZodError } = require("zod");
const { AppError, NotFoundError } = require("../utils/errors");
const { logger } = require("../utils/logger");
const { formatZodIssues } = require("./validate");

function normalizeError(err) {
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

  if (err?.message === "CORS origin not allowed") {
    return {
      statusCode: 403,
      code: "CORS_FORBIDDEN",
      message: "CORS origin not allowed",
      details: [],
      extraHeaders: {},
    };
  }

  if (err?.name === "MulterError") {
    const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return {
      statusCode,
      code: `UPLOAD_${err.code || "ERROR"}`,
      message: err.message || "File upload rejected",
      details: err.field ? [{ field: err.field, message: err.message }] : [],
      extraHeaders: {},
    };
  }

  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400)) {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "Malformed JSON request body",
      details: [],
      extraHeaders: {},
    };
  }

  if (err?.name === "ValidationError" && err.errors && typeof err.errors === "object") {
    const details = Object.entries(err.errors).map(([field, val]) => ({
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

  if (err?.name === "CastError") {
    return {
      statusCode: 400,
      code: "INVALID_IDENTIFIER",
      message: `Invalid identifier for field "${err.path || "id"}"`,
      details: [{ field: err.path || "id", message: err.message }],
      extraHeaders: {},
    };
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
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

  if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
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
    Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;

  return {
    statusCode,
    code: statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
    message:
      statusCode >= 500 && isProd
        ? "Internal server error"
        : err?.message || "Internal server error",
    details: [],
    extraHeaders: {},
  };
}

function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}

function errorHandler(err, req, res, _next) {
  const normalized = normalizeError(err);
  const log = req.log || logger;

  if (normalized.statusCode >= 500) {
    log.error({ err, code: normalized.code, statusCode: normalized.statusCode }, normalized.message);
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

  const responseBody = {
    success: false,
    code: normalized.code,
    message: normalized.message,
    details: normalized.details,
  };

  if (err?.retryAfterSeconds) {
    responseBody.retryAfterSeconds = err.retryAfterSeconds;
  }

  res.status(normalized.statusCode).json(responseBody);
}

module.exports = {
  normalizeError,
  notFoundHandler,
  errorHandler,
};
