class AppError extends Error {
  constructor(message, { statusCode = 500, code = "INTERNAL_ERROR", details = [], isOperational = true } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = "Request validation failed", details = []) {
    super(message, {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      details,
    });
  }
}

class AuthError extends AppError {
  constructor(message = "Authentication required", details = []) {
    super(message, {
      statusCode: 401,
      code: "AUTH_ERROR",
      details,
    });
  }
}

class ForbiddenError extends AppError {
  constructor(message = "Forbidden", details = []) {
    super(message, {
      statusCode: 403,
      code: "FORBIDDEN",
      details,
    });
  }
}

class NotFoundError extends AppError {
  constructor(message = "Resource not found", details = []) {
    super(message, {
      statusCode: 404,
      code: "NOT_FOUND",
      details,
    });
  }
}

class ConflictError extends AppError {
  constructor(message = "Resource conflict", details = []) {
    super(message, {
      statusCode: 409,
      code: "CONFLICT",
      details,
    });
  }
}

class AccountLockedError extends AppError {
  constructor(message = "Account temporarily locked", details = []) {
    super(message, {
      statusCode: 423,
      code: "ACCOUNT_LOCKED",
      details,
    });
  }
}

class RateLimitError extends AppError {
  constructor(message = "Too many requests", retryAfterSeconds = 60) {
    super(message, {
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
      details: [{ field: "rateLimit", message: `Retry after ${retryAfterSeconds}s`, retryAfterSeconds }],
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class ServiceUnavailableError extends AppError {
  constructor(message = "Service temporarily unavailable", details = []) {
    super(message, {
      statusCode: 503,
      code: "SERVICE_UNAVAILABLE",
      details,
    });
  }
}

module.exports = {
  AppError,
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  AccountLockedError,
  RateLimitError,
  ServiceUnavailableError,
};
