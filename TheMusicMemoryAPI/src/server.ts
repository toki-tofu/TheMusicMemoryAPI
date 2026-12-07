import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { createServer } from "node:http";
import cors from "cors";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { authenticate } from "./middleware/auth";
import {
  createRateLimiter,
  resolveIpAndLoginKey,
  resolveUserOrIpKey,
} from "./middleware/rateLimit";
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
  throw new Error("JWT_SECRET n'est pas configuré");
}

if (!env.APP_API_KEY) {
  throw new Error("APP_API_KEY n'est pas configurée");
}

const globalRateLimiter = createRateLimiter({
  prefix: "api-global",
  windowMs: ONE_MINUTE_MS,
  maxRequests: 300,
});

const authenticatedUserRateLimiter = createRateLimiter({
  prefix: "api-user",
  windowMs: ONE_MINUTE_MS,
  maxRequests: 120,
  keyGenerator: resolveUserOrIpKey,
});

const signupIpRateLimiter = createRateLimiter({
  prefix: "auth-signup-ip",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 50,
  message: "Trop de tentatives d'inscription depuis ce réseau, veuillez réessayer plus tard",
});

const signupRateLimiter = createRateLimiter({
  prefix: "auth-signup",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 5,
  message: "Trop de tentatives d'inscription, veuillez réessayer plus tard",
  keyGenerator: resolveIpAndLoginKey,
});

const signinIpRateLimiter = createRateLimiter({
  prefix: "auth-signin-ip",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 100,
  message: "Trop de tentatives de connexion depuis ce réseau, veuillez réessayer plus tard",
});

const signinRateLimiter = createRateLimiter({
  prefix: "auth-signin",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 10,
  message: "Trop de tentatives de connexion, veuillez réessayer plus tard",
  keyGenerator: resolveIpAndLoginKey,
});

const accountMutationRateLimiter = createRateLimiter({
  prefix: "account-mutation",
  windowMs: FIFTEEN_MINUTES_MS,
  maxRequests: 10,
  message: "Trop de tentatives de modification de compte, veuillez réessayer plus tard",
  keyGenerator: resolveUserOrIpKey,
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

// Route simple permettant de vérifier que le serveur HTTP fonctionne.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(requireAppKey);
app.use(globalRateLimiter);

app.post("/signup", signupIpRateLimiter, signupRateLimiter, user.signup);
app.post("/signin", signinIpRateLimiter, signinRateLimiter, user.signin);

// Routes du compte courant : elles exigent un JWT valide.
app.get("/me", authenticate, authenticatedUserRateLimiter, user.me);
app.patch(
  "/me",
  authenticate,
  authenticatedUserRateLimiter,
  accountMutationRateLimiter,
  user.updateMe,
);
app.delete(
  "/me",
  authenticate,
  authenticatedUserRateLimiter,
  accountMutationRateLimiter,
  user.deleteMe,
);

// Routes de la bibliothèque personnelle d'albums : elles exigent aussi un JWT valide.
app.get("/me/albums", authenticate, authenticatedUserRateLimiter, album.getMyAlbums);
app.post("/me/albums", authenticate, authenticatedUserRateLimiter, album.saveAlbum);
app.patch("/me/albums/:albumId", authenticate, authenticatedUserRateLimiter, album.rateAlbum);
app.delete("/me/albums/:albumId", authenticate, authenticatedUserRateLimiter, album.removeAlbum);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (typeof error === "object" && error !== null) {
    if ("name" in error && error.name === "UnauthorizedError") {
      return res.status(401).json({ message: "Jeton invalide" });
    }

    if (
      ("type" in error && error.type === "entity.too.large") ||
      ("status" in error && error.status === 413)
    ) {
      return res.status(413).json({ message: "Requête trop volumineuse" });
    }

    if (
      ("type" in error && error.type === "entity.parse.failed") ||
      (error instanceof SyntaxError && "status" in error && error.status === 400)
    ) {
      return res.status(400).json({ message: "Corps JSON invalide" });
    }
  }

  const message = error instanceof Error ? error.message : "Erreur inconnue";
  console.error(message);
  res.status(500).json({ message: "Erreur interne du serveur" });
});

export default httpServerHandler({ port });
