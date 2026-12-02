import { env } from "cloudflare:workers";
import type { Request, RequestHandler } from "express";
import { normalizeClientIp } from "../utils/validation";

export interface RateLimiterOptions {
  prefix: string;
  windowMs: number;
  maxRequests: number;
  message?: string;
}

interface RateLimitRow {
  count: number;
  resetAt: number;
}

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

const UPSERT_RATE_LIMIT_SQL = `
INSERT INTO "RateLimit" ("key", "count", "resetAt")
VALUES (?1, 1, ?2)
ON CONFLICT("key") DO UPDATE SET
  "count" = CASE
    WHEN "RateLimit"."resetAt" <= ?3 THEN 1
    ELSE "RateLimit"."count" + 1
  END,
  "resetAt" = CASE
    WHEN "RateLimit"."resetAt" <= ?3 THEN ?2
    ELSE "RateLimit"."resetAt"
  END
RETURNING "count", "resetAt"
`.trim();

const CLEANUP_EXPIRED_SQL = `DELETE FROM "RateLimit" WHERE "resetAt" <= ?1`;

let lastCleanupAt = 0;

function resolveClientIp(req: Request): string {
  return (
    normalizeClientIp(req.get("cf-connecting-ip")) ??
    normalizeClientIp(req.ip) ??
    "unknown"
  );
}

async function cleanupExpiredWindows(now: number): Promise<void> {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return;
  }

  lastCleanupAt = now;
  try {
    await env.DB.prepare(CLEANUP_EXPIRED_SQL).bind(now).run();
  } catch {
    // Cleanup failures should not block incoming requests.
  }
}

/**
 * Creates a Cloudflare D1-backed rate limiting middleware keyed by normalized client IP.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  return async (req, res, next) => {
    const now = Date.now();
    const nextResetAt = now + options.windowMs;
    const clientIp = resolveClientIp(req);
    const bucketKey = `${options.prefix}:${clientIp}`;

    const row = await env.DB.prepare(UPSERT_RATE_LIMIT_SQL)
      .bind(bucketKey, nextResetAt, now)
      .first<RateLimitRow>();

    await cleanupExpiredWindows(now);

    const count = row?.count ?? 1;
    const resetAt = row?.resetAt ?? nextResetAt;
    const resetSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    const remaining = Math.max(0, options.maxRequests - count);

    res.setHeader("RateLimit-Limit", String(options.maxRequests));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (count > options.maxRequests) {
      res.setHeader("Retry-After", String(resetSeconds));
      return res.status(429).json({
        message: options.message ?? "Too many requests, please try again later",
      });
    }

    next();
  };
}
