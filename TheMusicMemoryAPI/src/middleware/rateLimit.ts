import { env } from "cloudflare:workers";
import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { Request as AuthRequest } from "express-jwt";
import { isPlainObject, normalizeClientIp } from "../utils/validation";

export interface RateLimiterOptions {
  prefix: string;
  windowMs: number;
  maxRequests: number;
  message?: string;
  keyGenerator?: (req: Request) => string;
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

export function resolveClientIp(req: Request): string {
  return (
    normalizeClientIp(req.get("cf-connecting-ip")) ??
    normalizeClientIp(req.ip) ??
    "unknown"
  );
}

/**
 * Génère une clé de limitation basée sur l'IP normalisée et l'identifiant haché,
 * afin que les tentatives d'une personne ne bloquent pas les autres sur une IP partagée.
 */
export function resolveIpAndLoginKey(req: Request): string {
  const clientIp = resolveClientIp(req);
  const rawLogin = isPlainObject(req.body) ? req.body.login : undefined;
  if (typeof rawLogin !== "string") {
    return `${clientIp}:invalid`;
  }

  const normalizedLogin = rawLogin.trim().toLowerCase();
  if (normalizedLogin.length === 0) {
    return `${clientIp}:invalid`;
  }

  const loginHash = createHash("sha256")
    .update(normalizedLogin)
    .digest("hex")
    .slice(0, 32);
  return `${clientIp}:login:${loginHash}`;
}

/**
 * Génère une clé de limitation basée sur l'ID utilisateur JWT authentifié si disponible,
 * ou sur l'adresse IP du client par défaut.
 */
export function resolveUserOrIpKey(req: Request): string {
  const authUser = (req as AuthRequest).auth as { id?: unknown } | undefined;
  if (
    typeof authUser?.id === "number" &&
    Number.isInteger(authUser.id) &&
    authUser.id > 0
  ) {
    return `user:${authUser.id}`;
  }
  return `ip:${resolveClientIp(req)}`;
}

async function cleanupExpiredWindows(now: number): Promise<void> {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
    return;
  }

  lastCleanupAt = now;
  try {
    await env.DB.prepare(CLEANUP_EXPIRED_SQL).bind(now).run();
  } catch {
    // Les erreurs de nettoyage ne doivent pas bloquer les requêtes entrantes.
  }
}

/**
 * Crée un middleware de limitation de débit (rate limiting) adossé à Cloudflare D1.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const getKey = options.keyGenerator ?? resolveClientIp;

  return async (req, res, next) => {
    const now = Date.now();
    const nextResetAt = now + options.windowMs;
    const bucketKey = `${options.prefix}:${getKey(req)}`;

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
        message: options.message ?? "Trop de requêtes, veuillez réessayer plus tard",
      });
    }

    next();
  };
}
