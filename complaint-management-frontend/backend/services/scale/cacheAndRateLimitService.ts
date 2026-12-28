import Redis from "ioredis";
import type { NextFunction, Request, Response } from "express";
import { RateLimitError } from "../../utils/errors";
import { logger } from "../../utils/logger";

interface MemoryCacheItem {
  value: string;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 1000;
const memoryCache = new Map<string, MemoryCacheItem>();
const memoryRateWindows = new Map<string, { count: number; resetAt: number }>();

let redisClient: Redis | null = null;
let redisReady = false;

const cacheMetrics = {
  hits: 0,
  misses: 0,
  sets: 0,
  invalidations: 0,
};

export function initScaleRedis(): boolean {
  const url = String(process.env.REDIS_URL || "").trim();
  if (!url || process.env.NODE_ENV === "test") {
    redisReady = false;
    return false;
  }
  if (redisClient) return redisReady;
  try {
    redisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
    });
    redisClient.on("ready", () => {
      redisReady = true;
      logger.info("Scale Redis cache & distributed rate-limiter connected");
    });
    redisClient.on("error", (err) => {
      redisReady = false;
      logger.warn({ err }, "Scale Redis error; falling back to in-memory LRU cache");
    });
    void redisClient.connect().catch(() => {
      redisReady = false;
    });
    return true;
  } catch {
    redisReady = false;
    return false;
  }
}

export async function closeScaleRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
    redisReady = false;
  }
}

export function resetMemoryCacheAndRateLimits(): void {
  memoryCache.clear();
  memoryRateWindows.clear();
  cacheMetrics.hits = 0;
  cacheMetrics.misses = 0;
  cacheMetrics.sets = 0;
  cacheMetrics.invalidations = 0;
}

function pruneExpiredMemory(): void {
  const now = Date.now();
  for (const [k, item] of memoryCache.entries()) {
    if (item.expiresAt <= now) memoryCache.delete(k);
  }
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (redisReady && redisClient) {
    try {
      const raw = await redisClient.get(`cms:${key}`);
      if (raw !== null) {
        cacheMetrics.hits += 1;
        return JSON.parse(raw) as T;
      }
      cacheMetrics.misses += 1;
      return null;
    } catch {
      // fallback to memory
    }
  }

  const item = memoryCache.get(key);
  if (item && item.expiresAt > Date.now()) {
    // LRU touch
    memoryCache.delete(key);
    memoryCache.set(key, item);
    cacheMetrics.hits += 1;
    return JSON.parse(item.value) as T;
  }
  if (item) memoryCache.delete(key);
  cacheMetrics.misses += 1;
  return null;
}

export async function cacheSet(key: string, value: unknown, ttlSeconds = 60): Promise<void> {
  const serialized = JSON.stringify(value);
  cacheMetrics.sets += 1;

  if (redisReady && redisClient) {
    try {
      await redisClient.set(`cms:${key}`, serialized, "EX", Math.max(1, ttlSeconds));
      return;
    } catch {
      // fallback to memory
    }
  }

  pruneExpiredMemory();
  memoryCache.set(key, {
    value: serialized,
    expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });
}

export async function cacheInvalidatePrefix(prefix: string): Promise<number> {
  let removed = 0;
  if (redisReady && redisClient) {
    try {
      const keys = await redisClient.keys(`cms:${prefix}*`);
      if (keys.length > 0) {
        removed += await redisClient.del(...keys);
      }
    } catch {
      // fallback
    }
  }

  for (const k of Array.from(memoryCache.keys())) {
    if (!prefix || k.startsWith(prefix)) {
      memoryCache.delete(k);
      removed += 1;
    }
  }
  cacheMetrics.invalidations += removed;
  return removed;
}

export async function getOrSetCache<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>
): Promise<{ data: T; cacheHit: boolean }> {
  const hit = await cacheGet<T>(key);
  if (hit !== null) {
    return { data: hit, cacheHit: true };
  }
  const fresh = await loader();
  await cacheSet(key, fresh, ttlSeconds);
  return { data: fresh, cacheHit: false };
}

export function getCacheStats() {
  pruneExpiredMemory();
  const totalLookups = cacheMetrics.hits + cacheMetrics.misses;
  return {
    backend: redisReady ? "redis" : "memory-lru",
    redisConnected: redisReady,
    entriesInMemory: memoryCache.size,
    hits: cacheMetrics.hits,
    misses: cacheMetrics.misses,
    hitRatePct: totalLookups > 0 ? Number(((cacheMetrics.hits / totalLookups) * 100).toFixed(1)) : 0,
    sets: cacheMetrics.sets,
    invalidations: cacheMetrics.invalidations,
  };
}

export async function invalidateCacheScope(
  scope: "all" | "config" | "kb" | "analytics" | "tenant",
  tenantId?: string
): Promise<number> {
  if (scope === "all") return cacheInvalidatePrefix("");
  if (scope === "tenant" && tenantId) {
    let total = 0;
    total += await cacheInvalidatePrefix(`config:${tenantId}`);
    total += await cacheInvalidatePrefix(`kb:${tenantId}`);
    total += await cacheInvalidatePrefix(`analytics:${tenantId}`);
    total += await cacheInvalidatePrefix(`tenant:${tenantId}`);
    return total;
  }
  const prefix = tenantId ? `${scope}:${tenantId}` : `${scope}:`;
  return cacheInvalidatePrefix(prefix);
}

// ===============================
// DISTRIBUTED RATE LIMITER (REDIS ATOMIC COUNTER + MEMORY FALLBACK)
// ===============================

export interface DistributedRateLimiterOptions {
  namespace?: string;
  windowMs?: number;
  max?: number;
  message?: string;
}

export function createDistributedRateLimiter({
  namespace = "global",
  windowMs = 60_000,
  max = 300,
  message = "Too many requests",
}: DistributedRateLimiterOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `rl:${namespace}:${ip}`;
    const now = Date.now();

    if (redisReady && redisClient) {
      try {
        const count = await redisClient.incr(`cms:${key}`);
        if (count === 1) {
          await redisClient.pexpire(`cms:${key}`, windowMs);
        }
        const ttlMs = Math.max(1000, await redisClient.pttl(`cms:${key}`));
        res.setHeader("X-RateLimit-Backend", "redis");
        res.setHeader("X-RateLimit-Limit", String(max));
        res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - count)));
        res.setHeader("X-RateLimit-Reset", String(Math.ceil((now + ttlMs) / 1000)));
        if (count > max) {
          return next(new RateLimitError(message, Math.ceil(ttlMs / 1000)));
        }
        return next();
      } catch {
        // fallback cleanly to in-memory limiter
      }
    }

    const entry = memoryRateWindows.get(key);
    if (!entry || now > entry.resetAt) {
      const resetAt = now + windowMs;
      memoryRateWindows.set(key, { count: 1, resetAt });
      res.setHeader("X-RateLimit-Backend", "memory");
      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - 1)));
      res.setHeader("X-RateLimit-Reset", String(Math.ceil(resetAt / 1000)));
      return next();
    }

    entry.count += 1;
    res.setHeader("X-RateLimit-Backend", "memory");
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - entry.count)));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));
    if (entry.count > max) {
      return next(new RateLimitError(message, Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
    }
    return next();
  };
}
