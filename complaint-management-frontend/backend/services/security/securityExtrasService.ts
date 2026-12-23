import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { AuditLog, type ILoginGeo } from "../../models";
import { getSystemConfig } from "../../config/db";
import { verifyCaptchaChallenge } from "../feedback/anonymousService";
import { ForbiddenError } from "../../utils/errors";

// ===============================
// 1. CAPTCHA / CLOUDFLARE TURNSTILE VERIFIER
// ===============================

export interface SecurityExtrasOverrides {
  fetchImpl?: typeof fetch;
}

let extrasOverrides: SecurityExtrasOverrides = {};

export function setSecurityExtrasOverrides(next: SecurityExtrasOverrides): void {
  extrasOverrides = next;
}

export function resetSecurityExtrasOverrides(): void {
  extrasOverrides = {};
}

export async function verifyPublicFormChallenge(params: {
  turnstileToken?: string;
  captchaToken?: string;
  captchaAnswer?: number | string;
  remoteIp?: string;
}): Promise<{ ok: boolean; provider: "turnstile" | "math-captcha"; reason?: string }> {
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || "").trim();

  if (params.turnstileToken && turnstileSecret) {
    const fetchFn = extrasOverrides.fetchImpl || fetch;
    try {
      const body = new URLSearchParams({
        secret: turnstileSecret,
        response: params.turnstileToken,
        ...(params.remoteIp ? { remoteip: params.remoteIp } : {}),
      });
      const resp = await fetchFn("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        "error-codes"?: string[];
      };
      if (data.success) {
        return { ok: true, provider: "turnstile" };
      }
      return {
        ok: false,
        provider: "turnstile",
        reason: `Turnstile rejected token: ${(data["error-codes"] || []).join(", ") || "invalid"}`,
      };
    } catch (err) {
      return {
        ok: false,
        provider: "turnstile",
        reason: err instanceof Error ? err.message : "Turnstile verification error",
      };
    }
  }

  if (params.captchaToken && params.captchaAnswer !== undefined) {
    const check = verifyCaptchaChallenge(params.captchaToken, params.captchaAnswer);
    return {
      ok: check.valid,
      provider: "math-captcha",
      reason: check.reason,
    };
  }

  return {
    ok: false,
    provider: turnstileSecret ? "turnstile" : "math-captcha",
    reason: "Missing CAPTCHA or Turnstile verification token",
  };
}

// ===============================
// 2. IP ALLOW / DENY LISTS (EXACT + IPv4 CIDR)
// ===============================

export function normalizeIp(rawIp: string): string {
  const clean = String(rawIp || "").trim();
  if (clean.startsWith("::ffff:")) return clean.slice(7);
  return clean;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    acc = (acc << 8) | n;
  }
  return acc >>> 0;
}

export function ipMatchesRule(ipRaw: string, ruleRaw: string): boolean {
  const ip = normalizeIp(ipRaw);
  const rule = normalizeIp(ruleRaw);
  if (!ip || !rule) return false;
  if (ip === rule) return true;

  if (rule.includes("/")) {
    const [base, prefixStr] = rule.split("/");
    const prefix = Number(prefixStr);
    const ipInt = ipv4ToInt(ip);
    const baseInt = ipv4ToInt(base);
    if (ipInt === null || baseInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return false;
    }
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (baseInt & mask);
  }
  return false;
}

export function evaluateIpAccess(
  ipRaw: string,
  allowList: string[] = [],
  denyList: string[] = []
): { allowed: boolean; reason?: string } {
  const ip = normalizeIp(ipRaw);
  const cleanDeny = denyList.map((s) => s.trim()).filter(Boolean);
  const cleanAllow = allowList.map((s) => s.trim()).filter(Boolean);

  for (const rule of cleanDeny) {
    if (ipMatchesRule(ip, rule)) {
      return { allowed: false, reason: `IP ${ip} blocked by deny-list rule (${rule})` };
    }
  }

  if (cleanAllow.length > 0) {
    const matched = cleanAllow.some((rule) => ipMatchesRule(ip, rule));
    if (!matched) {
      return { allowed: false, reason: `IP ${ip} is not in the configured IP allow-list` };
    }
  }

  return { allowed: true };
}

export function extractClientIp(req: Request): string {
  const overrideIp = req.headers["x-client-ip"] || req.headers["x-forwarded-for"];
  if (typeof overrideIp === "string" && overrideIp.trim()) {
    return normalizeIp(overrideIp.split(",")[0]);
  }
  return normalizeIp(req.ip || req.socket?.remoteAddress || "127.0.0.1");
}

export async function ipAccessControlMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  // Never block K8s health probes or Prometheus metrics scrape
  if (
    req.path.startsWith("/api/health/") ||
    req.path === "/health" ||
    req.path === "/metrics"
  ) {
    next();
    return;
  }

  try {
    const cfg = await getSystemConfig().catch(() => null);
    const allowList = cfg?.securitySettings?.ipAllowList || [];
    const denyList = cfg?.securitySettings?.ipDenyList || [];
    if (allowList.length === 0 && denyList.length === 0) {
      next();
      return;
    }

    const clientIp = extractClientIp(req);
    const decision = evaluateIpAccess(clientIp, allowList, denyList);
    if (!decision.allowed) {
      await AuditLog.create({
        actorEmail: req.user?.email || "anonymous",
        actorRole: req.user?.role || "Guest",
        action: "IP_ACCESS_BLOCKED",
        targetType: "Network",
        targetId: clientIp,
        details: decision.reason || "Blocked by IP policy",
        ip: clientIp,
      }).catch(() => {});
      next(new ForbiddenError(decision.reason || "Access denied by IP policy"));
      return;
    }
  } catch {
    // Fail open only if DB is not connected yet; route-level requireDatabase handles DB state
  }
  next();
}

// ===============================
// 3. GEO / IMPOSSIBLE-TRAVEL LOGIN DETECTION
// ===============================

export function extractGeoFromRequest(req: Request): ILoginGeo | null {
  const latRaw = req.headers["x-geo-lat"];
  const lonRaw = req.headers["x-geo-lon"];
  const lat = typeof latRaw === "string" ? Number(latRaw) : Number.NaN;
  const lon = typeof lonRaw === "string" ? Number(lonRaw) : Number.NaN;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }

  return {
    lat,
    lon,
    city: String(req.headers["x-geo-city"] || "Unknown City").slice(0, 80),
    country: String(req.headers["x-geo-country"] || req.headers["cf-ipcountry"] || "XX").slice(0, 40),
    ip: extractClientIp(req),
    timestamp: new Date().toISOString(),
  };
}

export function haversineDistanceKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLon * sinLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface ImpossibleTravelAssessment {
  alert: boolean;
  distanceKm: number;
  elapsedMinutes: number;
  impliedSpeedKmh: number;
  thresholdKmh: number;
  summary: string;
}

export function evaluateImpossibleTravel(
  prev: ILoginGeo | null | undefined,
  current: ILoginGeo | null,
  thresholdKmh = 900
): ImpossibleTravelAssessment {
  if (!prev || !current) {
    return {
      alert: false,
      distanceKm: 0,
      elapsedMinutes: 0,
      impliedSpeedKmh: 0,
      thresholdKmh,
      summary: "Insufficient geolocation history",
    };
  }

  const distanceKm = Math.round(haversineDistanceKm(prev, current));
  const prevMs = Date.parse(prev.timestamp);
  const curMs = Date.parse(current.timestamp);
  const elapsedHours = Math.max(0.01, (curMs - prevMs) / 3_600_000);
  const impliedSpeedKmh = Math.round(distanceKm / elapsedHours);
  const alert = distanceKm >= 150 && impliedSpeedKmh > thresholdKmh;

  return {
    alert,
    distanceKm,
    elapsedMinutes: Math.round(elapsedHours * 60),
    impliedSpeedKmh,
    thresholdKmh,
    summary: alert
      ? `Impossible travel detected: ${prev.city || prev.country} → ${current.city || current.country} (${distanceKm} km in ${Math.round(elapsedHours * 60)} min ≈ ${impliedSpeedKmh} km/h)`
      : `Normal travel velocity (${distanceKm} km, ${impliedSpeedKmh} km/h)`,
  };
}

// ===============================
// 4. PASSWORD BREACH CHECK (HIBP K-ANONYMITY)
// ===============================

// Offline fallback set of SHA-1 hashes for well-known breached passwords (used when network is disabled or in CI)
const KNOWN_BREACHED_SHA1_COUNTS: Record<string, number> = {
  "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8": 9545824, // "password"
  "7C4A8D09CA3762AF61E59520943DC26494F8941B": 24230577, // "123456"
  "7C222FB2927D828AF22F592134E8932480637C0D": 3765120, // "12345678"
  "356A192B7913B04C54574D18C28D46E6395428AB": 1200000, // "1"
  "B1B3773A05C0ED0176787A4F1574FF0075F7521E": 1854321, // "qwerty"
  "D033E22AE348AEB5660FC2140AEC35850C4DA997": 912340, // "admin"
  "F7C3BC1D808E04732ADF679965CCC34CA7AE3441": 2314900, // "123456789"
};

export interface PasswordBreachResult {
  breached: boolean;
  breachCount: number;
  hashPrefix: string;
  source: "hibp-live" | "offline-k-anonymity-dataset";
}

export async function checkPasswordBreachKAnonymity(
  password: string
): Promise<PasswordBreachResult> {
  const sha1 = crypto.createHash("sha1").update(String(password)).digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);

  const liveEnabled =
    process.env.HIBP_LIVE_CHECK === "true" || Boolean(extrasOverrides.fetchImpl);

  if (liveEnabled) {
    const fetchFn = extrasOverrides.fetchImpl || fetch;
    try {
      const resp = await fetchFn(`https://api.pwnedpasswords.com/range/${prefix}`, {
        headers: {
          "Add-Padding": "true",
          "User-Agent": "Campus-CMS-Security-Checker/4.10",
        },
      });
      if (resp.ok) {
        const text = await resp.text();
        for (const line of text.split(/\r?\n/)) {
          const [lineSuffix, countStr] = line.trim().split(":");
          if (lineSuffix && lineSuffix.toUpperCase() === suffix) {
            const count = Number(countStr) || 1;
            return { breached: count > 0, breachCount: count, hashPrefix: prefix, source: "hibp-live" };
          }
        }
        return { breached: false, breachCount: 0, hashPrefix: prefix, source: "hibp-live" };
      }
    } catch {
      // Gracefully fall back to offline dataset when HIBP unreachable
    }
  }

  const offlineCount = KNOWN_BREACHED_SHA1_COUNTS[sha1] || 0;
  return {
    breached: offlineCount > 0,
    breachCount: offlineCount,
    hashPrefix: prefix,
    source: "offline-k-anonymity-dataset",
  };
}

// ===============================
// 5. SECURITY HEADERS & CSP REVIEW (WITH REPORT-ONLY MODE)
// ===============================

export interface CspViolationRecord {
  receivedAt: string;
  documentUri: string;
  violatedDirective: string;
  blockedUri: string;
  sourceFile?: string;
}

const recentCspViolations: CspViolationRecord[] = [];

export function recordCspViolation(rawBody: Record<string, unknown>): CspViolationRecord {
  const report = (rawBody["csp-report"] as Record<string, unknown> | undefined) || rawBody;
  const entry: CspViolationRecord = {
    receivedAt: new Date().toISOString(),
    documentUri: String(report["document-uri"] || report.documentUri || "").slice(0, 200),
    violatedDirective: String(report["violated-directive"] || report.violatedDirective || "unknown").slice(0, 120),
    blockedUri: String(report["blocked-uri"] || report.blockedUri || "").slice(0, 200),
    sourceFile: String(report["source-file"] || report.sourceFile || "").slice(0, 200),
  };
  recentCspViolations.unshift(entry);
  if (recentCspViolations.length > 50) recentCspViolations.pop();
  return entry;
}

export function buildCspPolicyString(): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "connect-src 'self' ws: wss:",
    "report-uri /api/security/csp-report",
  ].join("; ");
}

export function securityHeadersAndCspMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  const cspPolicy = buildCspPolicyString();
  const reportOnly = process.env.CSP_REPORT_ONLY !== "false";

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");

  if (reportOnly) {
    res.setHeader("Content-Security-Policy-Report-Only", cspPolicy);
  } else {
    res.setHeader("Content-Security-Policy", cspPolicy);
  }
  next();
}

export async function getSecurityHeadersReview() {
  const cfg = await getSystemConfig().catch(() => null);
  const reportOnly =
    process.env.CSP_REPORT_ONLY !== "false" || Boolean(cfg?.securitySettings?.cspReportOnly);
  const cspHeaderName = reportOnly
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";

  return {
    reviewedAt: new Date().toISOString(),
    cspMode: reportOnly ? "report-only" : "enforced",
    cspHeaderName,
    cspPolicy: buildCspPolicyString(),
    headers: [
      { name: cspHeaderName, value: buildCspPolicyString(), status: reportOnly ? "report-only" : "enforced" },
      { name: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains", status: "enforced" },
      { name: "X-Content-Type-Options", value: "nosniff", status: "enforced" },
      { name: "X-Frame-Options", value: "DENY", status: "enforced" },
      { name: "Referrer-Policy", value: "strict-origin-when-cross-origin", status: "enforced" },
      { name: "Permissions-Policy", value: "geolocation=(), camera=(), microphone=()", status: "enforced" },
      { name: "Cross-Origin-Opener-Policy", value: "same-origin", status: "enforced" },
      { name: "Cross-Origin-Resource-Policy", value: "same-origin", status: "enforced" },
    ],
    recentCspViolations: recentCspViolations.slice(0, 20),
    ipRules: {
      allowList: cfg?.securitySettings?.ipAllowList || [],
      denyList: cfg?.securitySettings?.ipDenyList || [],
    },
    captchaOnPublicForms: Boolean(cfg?.securitySettings?.captchaOnPublicForms),
    blockBreachedPasswords: Boolean(cfg?.securitySettings?.blockBreachedPasswords),
    impossibleTravelKmh: cfg?.securitySettings?.impossibleTravelKmh ?? 900,
  };
}
