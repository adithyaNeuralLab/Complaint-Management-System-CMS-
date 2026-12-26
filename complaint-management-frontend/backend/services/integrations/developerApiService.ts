import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { ApiKeyUsageLog, DeveloperApiKey } from "../../models";
import { buildOpenApiSpec } from "../../utils/openapi";
import { AuthError, ForbiddenError, RateLimitError } from "../../utils/errors";
import { nowIso } from "../complaintHelpers";

export interface ApiKeyContext {
  keyId: string;
  keyPrefix: string;
  name: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerRole: string;
  scopes: string[];
  rateLimitPerMin: number;
}

export interface ApiKeyAuthenticatedRequest extends Request {
  apiKey?: ApiKeyContext;
}

interface KeyRateWindow {
  timestamps: number[];
}

const keyRateWindows = new Map<string, KeyRateWindow>();

export function resetApiKeyRateLimits(): void {
  keyRateWindows.clear();
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey.trim()).digest("hex");
}

export async function createDeveloperApiKey(input: {
  name: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerRole: string;
  scopes: string[];
  rateLimitPerMin?: number;
  expiresInDays?: number;
}) {
  const rawKey = `cms_live_${crypto.randomBytes(20).toString("hex")}`;
  const keyId = `KEY-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const keyPrefix = rawKey.slice(0, 16);
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 24 * 3600 * 1000).toISOString()
    : null;

  const created = await DeveloperApiKey.create({
    keyId,
    name: input.name,
    keyHash: hashApiKey(rawKey),
    keyPrefix,
    ownerUserId: input.ownerUserId,
    ownerEmail: input.ownerEmail.toLowerCase(),
    ownerRole: input.ownerRole,
    scopes: Array.from(new Set(input.scopes)),
    rateLimitPerMin: input.rateLimitPerMin ?? 60,
    enabled: true,
    expiresAt,
    lastUsedAt: null,
    totalRequests: 0,
    createdAtIso: nowIso(),
  });

  return {
    apiKey: {
      keyId: created.keyId,
      name: created.name,
      keyPrefix: created.keyPrefix,
      ownerEmail: created.ownerEmail,
      ownerRole: created.ownerRole,
      scopes: created.scopes,
      rateLimitPerMin: created.rateLimitPerMin,
      enabled: created.enabled,
      expiresAt: created.expiresAt,
      createdAtIso: created.createdAtIso,
    },
    rawKey,
    warning: "Copy this API key now. Only its SHA-256 hash is stored and it cannot be retrieved again.",
  };
}

function extractRawApiKey(req: Request): string {
  const xKey = req.headers["x-api-key"];
  if (typeof xKey === "string" && xKey.trim()) return xKey.trim();
  const auth = req.headers.authorization || "";
  if (auth.startsWith("ApiKey ")) return auth.slice(7).trim();
  if (auth.startsWith("Bearer cms_live_")) return auth.slice(7).trim();
  return "";
}

export function requireApiKeyScope(requiredScope?: string) {
  return async (
    req: ApiKeyAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const startedAt = Date.now();
    const rawKey = extractRawApiKey(req);
    if (!rawKey) {
      return next(new AuthError("Missing X-API-Key header"));
    }

    const keyHash = hashApiKey(rawKey);
    const keyDoc = await DeveloperApiKey.findOne({ keyHash });
    if (!keyDoc || !keyDoc.enabled) {
      return next(new AuthError("Invalid or revoked developer API key"));
    }
    if (keyDoc.expiresAt && Date.parse(keyDoc.expiresAt) < Date.now()) {
      return next(new AuthError("Developer API key has expired"));
    }

    // Per-key 60-second sliding-window rate limit
    const now = Date.now();
    const windowMs = 60_000;
    const limit = Math.max(1, keyDoc.rateLimitPerMin || 60);
    const entry = keyRateWindows.get(keyDoc.keyId) || { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

    const remainingBefore = Math.max(0, limit - entry.timestamps.length);
    const resetUnix = Math.ceil(((entry.timestamps[0] || now) + windowMs) / 1000);
    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader("X-RateLimit-Reset", String(resetUnix));

    if (entry.timestamps.length >= limit) {
      res.setHeader("X-RateLimit-Remaining", "0");
      await ApiKeyUsageLog.create({
        keyId: keyDoc.keyId,
        keyPrefix: keyDoc.keyPrefix,
        method: req.method,
        path: req.originalUrl || req.path,
        scopeUsed: requiredScope || "public",
        statusCode: 429,
        latencyMs: Math.max(1, Date.now() - startedAt),
        ip: req.ip || "",
        timestampIso: nowIso(),
      });
      return next(
        new RateLimitError(
          `API key '${keyDoc.keyPrefix}' exceeded rate limit of ${limit} req/min`,
          Math.max(1, resetUnix - Math.floor(now / 1000))
        )
      );
    }

    entry.timestamps.push(now);
    keyRateWindows.set(keyDoc.keyId, entry);
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, remainingBefore - 1)));

    if (requiredScope && !keyDoc.scopes.includes(requiredScope)) {
      await ApiKeyUsageLog.create({
        keyId: keyDoc.keyId,
        keyPrefix: keyDoc.keyPrefix,
        method: req.method,
        path: req.originalUrl || req.path,
        scopeUsed: requiredScope,
        statusCode: 403,
        latencyMs: Math.max(1, Date.now() - startedAt),
        ip: req.ip || "",
        timestampIso: nowIso(),
      });
      return next(
        new ForbiddenError(`API key lacks required scope '${requiredScope}'`)
      );
    }

    req.apiKey = {
      keyId: keyDoc.keyId,
      keyPrefix: keyDoc.keyPrefix,
      name: keyDoc.name,
      ownerUserId: keyDoc.ownerUserId,
      ownerEmail: keyDoc.ownerEmail,
      ownerRole: keyDoc.ownerRole,
      scopes: keyDoc.scopes,
      rateLimitPerMin: limit,
    };

    res.on("finish", () => {
      const latencyMs = Math.max(1, Date.now() - startedAt);
      void Promise.all([
        DeveloperApiKey.updateOne(
          { keyId: keyDoc.keyId },
          { $inc: { totalRequests: 1 }, $set: { lastUsedAt: nowIso() } }
        ),
        ApiKeyUsageLog.create({
          keyId: keyDoc.keyId,
          keyPrefix: keyDoc.keyPrefix,
          method: req.method,
          path: req.originalUrl || req.path,
          scopeUsed: requiredScope || "public",
          statusCode: res.statusCode,
          latencyMs,
          ip: req.ip || "",
          timestampIso: nowIso(),
        }),
      ]).catch(() => undefined);
    });

    return next();
  };
}

export async function getDeveloperUsageDashboard(ownerEmailFilter?: string) {
  const keyQuery = ownerEmailFilter ? { ownerEmail: ownerEmailFilter.toLowerCase() } : {};
  const keys = await DeveloperApiKey.find(keyQuery, { keyHash: 0 })
    .sort({ createdAtIso: -1 })
    .lean();
  const keyIds = keys.map((k) => k.keyId);

  const logs =
    keyIds.length > 0
      ? await ApiKeyUsageLog.find({ keyId: { $in: keyIds } })
          .sort({ timestampIso: -1 })
          .limit(100)
          .lean()
      : [];

  let success2xx = 0;
  let client4xx = 0;
  let rateLimited429 = 0;
  let server5xx = 0;
  let latencySum = 0;
  const byScope: Record<string, number> = {};

  for (const log of logs) {
    latencySum += log.latencyMs || 0;
    if (log.statusCode === 429) rateLimited429 += 1;
    else if (log.statusCode >= 500) server5xx += 1;
    else if (log.statusCode >= 400) client4xx += 1;
    else success2xx += 1;
    const scope = log.scopeUsed || "public";
    byScope[scope] = (byScope[scope] || 0) + 1;
  }

  return {
    summary: {
      totalKeys: keys.length,
      activeKeys: keys.filter((k) => k.enabled).length,
      totalRequestsLogged: logs.length,
      success2xx,
      client4xx,
      rateLimited429,
      server5xx,
      avgLatencyMs: logs.length > 0 ? Math.round(latencySum / logs.length) : 0,
      byScope,
    },
    keys,
    recentLogs: logs.slice(0, 30),
  };
}

export function generateSdkSnippetsFromOpenApi(baseUrl: string) {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const spec = buildOpenApiSpec(cleanBase) as {
    info?: { version?: string; title?: string };
    paths?: Record<string, Record<string, { summary?: string }>>;
  };
  const allPaths = spec.paths || {};
  const publicEndpoints: Array<{ method: string; path: string; summary: string }> = [];

  for (const [routePath, methods] of Object.entries(allPaths)) {
    if (!routePath.startsWith("/api/v1/") && !routePath.startsWith("/api/integrations/")) continue;
    for (const [method, meta] of Object.entries(methods)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method.toLowerCase())) continue;
      publicEndpoints.push({
        method: method.toUpperCase(),
        path: routePath,
        summary: meta?.summary || `${method.toUpperCase()} ${routePath}`,
      });
    }
  }

  const javascript = `// Auto-generated Campus CMS JS SDK (OpenAPI v${spec.info?.version || "4.13.0"})
export class CampusCmsClient {
  constructor({ baseUrl = "${cleanBase}", apiKey }) {
    this.baseUrl = baseUrl.replace(/\\/+$/, "");
    this.apiKey = apiKey;
  }

  async request(method, path, body) {
    const res = await fetch(\`\${this.baseUrl}\${path}\`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": this.apiKey,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(\`CMS API error \${res.status}: \${await res.text()}\`);
    return res.json();
  }

  listComplaints(params = {}) {
    const qs = new URLSearchParams(params).toString();
    return this.request("GET", \`/api/v1/complaints\${qs ? "?" + qs : ""}\`);
  }

  createComplaint(payload) {
    return this.request("POST", "/api/v1/complaints", payload);
  }

  getStats() {
    return this.request("GET", "/api/v1/stats");
  }
}

// Usage:
const cms = new CampusCmsClient({ apiKey: "cms_live_YOUR_API_KEY" });
const { complaints } = await cms.listComplaints({ status: "Pending" });
console.log(complaints);`;

  const python = `# Auto-generated Campus CMS Python SDK (OpenAPI v${spec.info?.version || "4.13.0"})
import requests

class CampusCmsClient:
    def __init__(self, api_key: str, base_url: str = "${cleanBase}"):
        self.base_url = base_url.rstrip("/")
        self.session = requests.Session()
        self.session.headers.update({
            "X-API-Key": api_key,
            "Content-Type": "application/json",
        })

    def list_complaints(self, **params):
        resp = self.session.get(f"{self.base_url}/api/v1/complaints", params=params, timeout=10)
        resp.raise_for_status()
        return resp.json()

    def create_complaint(self, payload: dict):
        resp = self.session.post(f"{self.base_url}/api/v1/complaints", json=payload, timeout=10)
        resp.raise_for_status()
        return resp.json()

    def get_stats(self):
        resp = self.session.get(f"{self.base_url}/api/v1/stats", timeout=10)
        resp.raise_for_status()
        return resp.json()

# Usage:
client = CampusCmsClient(api_key="cms_live_YOUR_API_KEY")
print(client.list_complaints(status="Pending"))`;

  return {
    openApiVersion: spec.info?.version || "4.13.0",
    baseUrl: cleanBase,
    discoveredEndpointCount: publicEndpoints.length,
    endpoints: publicEndpoints.slice(0, 25),
    snippets: {
      javascript,
      python,
    },
  };
}
