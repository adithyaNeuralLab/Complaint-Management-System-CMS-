import fs from "fs";
import os from "os";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { errorHandler, normalizeError, notFoundHandler } from "../../middleware/errorHandler";
import { NotificationLog, SystemConfig } from "../../models";
import {
  computeWorkingSlaDueDate,
  startSlaScheduler,
  stopSlaScheduler,
} from "../../services/slaService";
import {
  AccountLockedError,
  AppError,
  AuthError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  ValidationError,
} from "../../utils/errors";
import {
  broadcastEvent,
  closeAllSseClients,
  dispatchMultiChannelNotification,
  getActiveSseClientCount,
  registerSseClient,
} from "../../utils/notifications";
import {
  createRateLimiter,
  isPrivateOrLocalHost,
  isSafeExternalUrl,
  sanitizeValue,
  validateUploadMagicBytes,
  verifyPassword,
} from "../../utils/security";
import { resetTestDatabase, startTestContext, stopTestContext } from "./setup";

describe("Backend Core Services, Error Normalization, SSE & Security Branch Coverage", () => {
  beforeAll(async () => {
    await startTestContext();
  });

  beforeEach(async () => {
    await resetTestDatabase();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    closeAllSseClients();
    stopSlaScheduler();
    await stopTestContext();
  });

  it("normalizes all custom, Zod, Multer, JSON, Mongoose, JWT, CORS, and unknown errors", () => {
    expect(normalizeError(new ValidationError("Bad field", [{ field: "a", message: "bad" }]))).toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
    });
    expect(normalizeError(new AuthError())).toMatchObject({ statusCode: 401, code: "AUTH_ERROR" });
    expect(normalizeError(new ForbiddenError())).toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(normalizeError(new NotFoundError())).toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
    expect(normalizeError(new ConflictError())).toMatchObject({ statusCode: 409, code: "CONFLICT" });
    expect(normalizeError(new AccountLockedError())).toMatchObject({
      statusCode: 423,
      code: "ACCOUNT_LOCKED",
    });
    expect(normalizeError(new ServiceUnavailableError())).toMatchObject({
      statusCode: 503,
      code: "SERVICE_UNAVAILABLE",
    });

    const rateErr = new RateLimitError("Slow down", 45);
    expect(normalizeError(rateErr)).toMatchObject({
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
      extraHeaders: { "Retry-After": "45" },
    });

    const zodResult = z.object({ email: z.string().email() }).safeParse({ email: "nope" });
    expect(zodResult.success).toBe(false);
    if (!zodResult.success) {
      expect(normalizeError(zodResult.error)).toMatchObject({
        statusCode: 400,
        code: "VALIDATION_ERROR",
      });
    }

    expect(normalizeError(new Error("CORS origin not allowed"))).toMatchObject({
      statusCode: 403,
      code: "CORS_FORBIDDEN",
    });

    expect(
      normalizeError({ name: "MulterError", code: "LIMIT_FILE_SIZE", message: "Too big", field: "files" })
    ).toMatchObject({ statusCode: 413, code: "UPLOAD_LIMIT_FILE_SIZE" });

    expect(
      normalizeError({ name: "MulterError", code: "LIMIT_FILE_COUNT", message: "Too many" })
    ).toMatchObject({ statusCode: 400, code: "UPLOAD_LIMIT_FILE_COUNT" });

    expect(normalizeError({ type: "entity.parse.failed" })).toMatchObject({
      statusCode: 400,
      code: "INVALID_JSON",
    });

    expect(
      normalizeError({
        name: "ValidationError",
        errors: { category: { message: "Required", kind: "required" } },
      })
    ).toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    expect(normalizeError({ name: "CastError", path: "_id", message: "Cast failed" })).toMatchObject({
      statusCode: 400,
      code: "INVALID_IDENTIFIER",
    });

    expect(normalizeError({ code: 11000, keyPattern: { email: 1 } })).toMatchObject({
      statusCode: 409,
      code: "CONFLICT",
    });
    expect(normalizeError({ code: 11000 })).toMatchObject({
      statusCode: 409,
      code: "CONFLICT",
      message: "Duplicate resource conflict",
    });

    expect(normalizeError({ name: "JsonWebTokenError" })).toMatchObject({
      statusCode: 401,
      code: "AUTH_ERROR",
    });
    expect(normalizeError({ name: "TokenExpiredError" })).toMatchObject({
      statusCode: 401,
      code: "AUTH_ERROR",
    });

    expect(normalizeError({ status: 418, message: "Teapot" })).toMatchObject({
      statusCode: 418,
      code: "REQUEST_ERROR",
    });
    expect(normalizeError(new Error("Boom"))).toMatchObject({
      statusCode: 500,
      code: "INTERNAL_ERROR",
    });
    expect(normalizeError("plain string error")).toMatchObject({
      statusCode: 500,
      code: "INTERNAL_ERROR",
    });
  });

  it("handles Express errorHandler and notFoundHandler including headersSent and Retry-After", () => {
    const nextSpy = vi.fn();
    notFoundHandler(
      { method: "GET", originalUrl: "/api/missing" } as Request,
      {} as Response,
      nextSpy as NextFunction
    );
    expect(nextSpy).toHaveBeenCalledWith(expect.any(NotFoundError));

    const headers: Record<string, string> = {};
    let statusCode = 0;
    let body: unknown = null;
    const mockRes = {
      headersSent: false,
      setHeader: (k: string, v: string) => {
        headers[k] = v;
      },
      status: (s: number) => {
        statusCode = s;
        return mockRes;
      },
      json: (payload: unknown) => {
        body = payload;
        return mockRes;
      },
    } as unknown as Response;

    errorHandler(
      new RateLimitError("Rate limit hit", 30),
      {} as Request,
      mockRes,
      vi.fn() as NextFunction
    );
    expect(statusCode).toBe(429);
    expect(headers["Retry-After"]).toBe("30");
    expect(body).toMatchObject({ success: false, code: "RATE_LIMIT_EXCEEDED", retryAfterSeconds: 30 });

    // 500 path + headersSent early return
    const sentJson = vi.fn();
    errorHandler(
      new AppError("Internal failure", { statusCode: 500 }),
      {} as Request,
      { headersSent: true, setHeader: vi.fn(), status: vi.fn(), json: sentJson } as unknown as Response,
      vi.fn() as NextFunction
    );
    expect(sentJson).not.toHaveBeenCalled();
  });

  it("manages SSE client lifecycle, broadcast resilience, and multi-channel webhook dispatch", async () => {
    const chunks: string[] = [];
    const closeHandlers: Array<() => void> = [];
    const req1 = {
      on: (_ev: string, fn: () => void) => {
        closeHandlers.push(fn);
      },
    };
    const res1 = {
      writeHead: vi.fn(),
      write: (chunk: string) => {
        chunks.push(chunk);
      },
      end: vi.fn(),
    };
    const resBroken = {
      writeHead: vi.fn(),
      write: vi.fn().mockImplementationOnce(() => {}).mockImplementation(() => {
        throw new Error("Socket closed");
      }),
      end: vi.fn(),
    };

    registerSseClient(req1, res1);
    registerSseClient({ on: vi.fn() }, resBroken);
    expect(getActiveSseClientCount()).toBe(2);

    // Broadcast removes broken client cleanly
    broadcastEvent("ping", { ok: true });
    expect(chunks.some((c) => c.includes("event: ping"))).toBe(true);
    expect(getActiveSseClientCount()).toBe(1);

    // Close all active SSE clients cleanly
    expect(closeAllSseClients()).toBe(1);
    expect(getActiveSseClientCount()).toBe(0);
    for (const fn of closeHandlers) fn();

    // Multi-channel webhook dispatch (success & failed webhook paths)
    await SystemConfig.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          notificationChannels: {
            emailEnabled: true,
            smsEnabled: true,
            whatsappEnabled: true,
            emailWebhookUrl: "https://hooks.example.com/email",
            smsGatewayUrl: "https://hooks.example.com/sms",
            whatsappWebhookUrl: "https://hooks.example.com/wa",
          },
        },
      },
      { upsert: true }
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({ ok: true } as globalThis.Response)
      .mockResolvedValueOnce({ ok: false } as globalThis.Response)
      .mockRejectedValueOnce(new Error("Network error"));

    const logs = await dispatchMultiChannelNotification({
      NotificationLog,
      SystemConfig,
      event: "TEST_DISPATCH",
      ticketId: "C999",
      subject: "Test",
      message: "Hello",
      recipientEmail: "student@campus.edu",
      recipientPhone: "+919845012345",
    });
    expect(logs.length).toBe(4);
  });

  it("validates security utilities (SSRF, magic bytes for all formats, rate limiter, sanitization, SLA scheduler)", () => {
    // SSRF & private host detection
    expect(isPrivateOrLocalHost("")).toBe(true);
    expect(isPrivateOrLocalHost("localhost")).toBe(true);
    expect(isPrivateOrLocalHost("127.0.0.1")).toBe(true);
    expect(isPrivateOrLocalHost("10.0.0.5")).toBe(true);
    expect(isPrivateOrLocalHost("192.168.1.10")).toBe(true);
    expect(isPrivateOrLocalHost("169.254.169.254")).toBe(true);
    expect(isPrivateOrLocalHost("172.20.0.1")).toBe(true);
    expect(isPrivateOrLocalHost("fe80::1")).toBe(true);
    expect(isPrivateOrLocalHost("hooks.campus.edu")).toBe(false);

    expect(isSafeExternalUrl("")).toBe(true);
    expect(isSafeExternalUrl("http://hooks.campus.edu")).toBe(false);
    expect(isSafeExternalUrl("https://127.0.0.1/hook")).toBe(false);
    expect(isSafeExternalUrl("not-a-url")).toBe(false);
    expect(isSafeExternalUrl("https://hooks.campus.edu/notify")).toBe(true);

    // Password edge cases & value sanitization
    expect(verifyPassword("abc", "")).toBe(false);
    expect(verifyPassword("abc", "nosalt")).toBe(false);
    expect(verifyPassword("abc", "salt:abcd")).toBe(false);
    expect(sanitizeValue({ $gt: 1, "a.b": 2, ok: "<script>alert(1)</script>safe", arr: ["x"] })).toEqual({
      ok: "safe",
      arr: ["x"],
    });

    // Magic bytes across all supported MIME types + nonexistent file
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cms-magic-"));
    try {
      const samples: Array<[string, Buffer, string]> = [
        ["a.pdf", Buffer.from("%PDF-1.7\n"), "application/pdf"],
        ["a.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"],
        ["a.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), "image/jpeg"],
        ["a.gif", Buffer.from("GIF89a00"), "image/gif"],
        ["a.webp", Buffer.from("RIFF0000WEBP"), "image/webp"],
        ["a.mp4", Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]), "video/mp4"],
        ["a.webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]), "video/webm"],
        ["a.docx", Buffer.from([0x50, 0x4b, 0x03, 0x04]), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
        ["a.doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]), "application/msword"],
        ["a.txt", Buffer.from("plain text evidence"), "text/plain"],
      ];
      for (const [name, buf, mime] of samples) {
        const fp = path.join(tmpDir, name);
        fs.writeFileSync(fp, buf);
        expect(validateUploadMagicBytes(fp, mime)).toBe(true);
      }
      const emptyFile = path.join(tmpDir, "empty.txt");
      fs.writeFileSync(emptyFile, Buffer.alloc(0));
      expect(validateUploadMagicBytes(emptyFile, "text/plain")).toBe(false);
      expect(validateUploadMagicBytes(path.join(tmpDir, "a.txt"), "application/x-unknown")).toBe(false);
      expect(validateUploadMagicBytes(path.join(tmpDir, "missing.bin"), "image/png")).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // Rate limiter allow + block
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, message: "Blocked" });
    const n1 = vi.fn();
    const n2 = vi.fn();
    const fakeReq = { ip: "198.51.100.1" } as Request;
    limiter(fakeReq, {} as Response, n1 as NextFunction);
    limiter(fakeReq, {} as Response, n2 as NextFunction);
    expect(n1).toHaveBeenCalledWith();
    expect(n2).toHaveBeenCalledWith(expect.any(RateLimitError));

    // SLA working-day calculation + scheduler start/stop
    const fridayAfternoon = Date.parse("2026-12-18T16:00:00.000Z"); // Friday
    const due = computeWorkingSlaDueDate(
      fridayAfternoon,
      24,
      ["Mon", "Tue", "Wed", "Thu", "Fri"],
      ["2026-12-21"] // Monday holiday
    );
    expect(Date.parse(due)).toBeGreaterThan(Date.parse("2026-12-22T00:00:00.000Z"));
    startSlaScheduler();
    startSlaScheduler(); // idempotent restart branch
    stopSlaScheduler();
  });
});
