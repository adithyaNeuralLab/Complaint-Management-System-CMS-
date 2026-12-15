import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";

export const REDACT_PATHS: string[] = [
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

export function createLogger(
  overrides: LoggerOptions = {},
  destination?: DestinationStream
): Logger {
  const defaultLevel =
    process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "silent" : "info");

  const options: LoggerOptions = {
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
  };

  return destination ? pino(options, destination) : pino(options);
}

export const logger: Logger = createLogger();
