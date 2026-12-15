export type ErrorCode =
  | "VALIDATION_ERROR"
  | "AUTH_ERROR"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ACCOUNT_LOCKED"
  | "RATE_LIMIT_EXCEEDED"
  | "SERVICE_UNAVAILABLE"
  | "CORS_FORBIDDEN"
  | "INVALID_JSON"
  | "INVALID_IDENTIFIER"
  | "REQUEST_ERROR"
  | "INTERNAL_ERROR"
  | `UPLOAD_${string}`;

export interface ErrorDetail {
  field: string;
  message: string;
  code?: string;
  retryAfterSeconds?: number;
}

export interface AppErrorOptions {
  statusCode?: number;
  code?: ErrorCode;
  details?: ErrorDetail[];
  isOperational?: boolean;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details: ErrorDetail[];
  public readonly isOperational: boolean;
  public retryAfterSeconds?: number;

  constructor(
    message: string,
    {
      statusCode = 500,
      code = "INTERNAL_ERROR",
      details = [],
      isOperational = true,
    }: AppErrorOptions = {}
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message = "Request validation failed", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 400,
      code: "VALIDATION_ERROR",
      details,
    });
  }
}

export class AuthError extends AppError {
  constructor(message = "Authentication required", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 401,
      code: "AUTH_ERROR",
      details,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 403,
      code: "FORBIDDEN",
      details,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 404,
      code: "NOT_FOUND",
      details,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource conflict", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 409,
      code: "CONFLICT",
      details,
    });
  }
}

export class AccountLockedError extends AppError {
  constructor(message = "Account temporarily locked", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 423,
      code: "ACCOUNT_LOCKED",
      details,
    });
  }
}

export class RateLimitError extends AppError {
  public override readonly retryAfterSeconds: number;

  constructor(message = "Too many requests", retryAfterSeconds = 60) {
    super(message, {
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
      details: [
        {
          field: "rateLimit",
          message: `Retry after ${retryAfterSeconds}s`,
          retryAfterSeconds,
        },
      ],
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service temporarily unavailable", details: ErrorDetail[] = []) {
    super(message, {
      statusCode: 503,
      code: "SERVICE_UNAVAILABLE",
      details,
    });
  }
}
