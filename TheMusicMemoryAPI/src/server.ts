import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { createServer } from "node:http";
import cors from "cors";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { authenticate } from "./middleware/auth";
import { createRateLimiter } from "./middleware/rateLimit";
import { requireAppKey } from "./middleware/requireAppKey";
import * as album from "./requestHandlers/album";
import * as user from "./requestHandlers/user";

const ONE_MINUTE_MS = 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * ONE_MINUTE_MS;

const app = express();
app.disable("x-powered-by");

const allowedOrigins = (env.CORS_ORIGIN ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0 && origin !== "*");

const port = 8080;
createServer(app).listen(port);

if (!env.JWT_SECRET) {
  throw new Error("JWT_SECRET is not configured");
}

if (!env.APP_API_KEY) {
  throw new Error("APP_API_KEY is not configured");
}

const globalRateLimiter = createRateLimiter({
  prefix: "api-global",
  windowMs: ONE_MINUTE_MS,
  maxRequests: 120,
});

const signupRateLimiter = createRateLimiter({
  prefix: "auth-signup",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 5,
  message: "Too many signup attempts, please try again later",
});

const signinRateLimiter = createRateLimiter({
  prefix: "auth-signin",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 10,
  message: "Too many signin attempts, please try again later",
});

const accountMutationRateLimiter = createRateLimiter({
  prefix: "account-mutation",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 10,
  message: "Too many account modification attempts, please try again later",
});

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader(
    "Permissions-Policy",
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  );
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.includes(origin));
  },
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-API-Key"],
}));

app.use(express.json({ limit: "16kb" }));

// Route simple permettant de verifier que le serveur HTTP fonctionne.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(requireAppKey);
app.use(globalRateLimiter);

app.post("/signup", signupRateLimiter, user.signup);
app.post("/signin", signinRateLimiter, user.signin);

// Routes du compte courant : elles exigent un JWT valide.
app.get("/me", authenticate, user.me);
app.patch("/me", accountMutationRateLimiter, authenticate, user.updateMe);
app.delete("/me", accountMutationRateLimiter, authenticate, user.deleteMe);

// Routes de la bibliotheque personnelle d'albums : elles exigent aussi un JWT valide.
app.get("/me/albums", authenticate, album.getMyAlbums);
app.post("/me/albums", authenticate, album.saveAlbum);
app.patch("/me/albums/:albumId", authenticate, album.rateAlbum);
app.delete("/me/albums/:albumId", authenticate, album.removeAlbum);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (typeof error === "object" && error !== null) {
    if ("name" in error && error.name === "UnauthorizedError") {
      return res.status(401).json({ message: "Invalid token" });
    }

    if (
      ("type" in error && error.type === "entity.too.large") ||
      ("status" in error && error.status === 413)
    ) {
      return res.status(413).json({ message: "Payload too large" });
    }

    if (
      ("type" in error && error.type === "entity.parse.failed") ||
      (error instanceof SyntaxError && "status" in error && error.status === 400)
    ) {
      return res.status(400).json({ message: "Invalid JSON payload" });
    }
  }

  const message = error instanceof Error ? error.message : "Unknown error";
  console.error(message);
  res.status(500).json({ message: "Internal server error" });
});

export default httpServerHandler({ port });
