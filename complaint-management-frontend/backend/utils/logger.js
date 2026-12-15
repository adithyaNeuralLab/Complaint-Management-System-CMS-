const pino = require("pino");

const REDACT_PATHS = [
  "password",
  "passwordHash",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
  "otpCode",
  "twoFactorSecret",
  "twoFactorBackupCodes",
  "secret",
  "*.password",
  "*.passwordHash",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.authorization",
  "*.cookie",
  "*.otpCode",
  "*.twoFactorSecret",
  "*.twoFactorBackupCodes",
  "*.secret",
  "req.headers.authorization",
  "req.headers.cookie",
  "req.body.password",
  "req.body.refreshToken",
  "req.body.otpCode",
  "req.body.code",
  "body.password",
  "body.refreshToken",
  "body.otpCode",
  "headers.authorization",
  "headers.cookie",
];

function createLogger(overrides = {}) {
  const defaultLevel =
    process.env.LOG_LEVEL ||
    (process.env.NODE_ENV === "test" ? "silent" : "info");

  return pino({
    name: "campus-cms-api",
    level: defaultLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
    base: {
      service: "campus-cms-backend",
      env: process.env.NODE_ENV || "development",
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
    ...overrides,
  });
}

const logger = createLogger();

module.exports = {
  logger,
  createLogger,
  REDACT_PATHS,
};
