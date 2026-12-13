import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { createServer } from "node:http";
import cors from "cors";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { requireAppKey } from "./middleware/requireAppKey";
import { authenticate } from "./middleware/auth";
import * as user from "./requestHandlers/user";

import * as album from "./requestHandlers/album";

const app = express();
const allowedOrigins = env.CORS_ORIGIN.split(",").map((origin) => origin.trim());

const port = 8080;
createServer(app).listen(port);

if (!env.JWT_SECRET) {
  throw new Error("JWT_SECRET is not configured");
}

if (!env.APP_API_KEY) {
  throw new Error("APP_API_KEY is not configured");
}

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.includes(origin));
  },
}));
app.use(express.json());

// Route simple permettant de verifier que le serveur HTTP fonctionne.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(requireAppKey);


app.post("/signup", user.signup);
app.post("/signin", user.signin);

// Routes du compte courant : elles exigent un JWT valide.
app.get("/me", authenticate, user.me);
app.patch("/me", authenticate, user.updateMe);
app.delete("/me", authenticate, user.deleteMe);

// Routes de la bibliotheque personnelle d'albums : elles exigent aussi un JWT valide.
app.get("/me/albums", authenticate, album.getMyAlbums);
app.post("/me/albums", authenticate, album.saveAlbum);
app.patch("/me/albums/:albumId", authenticate, album.rateAlbum);
app.delete("/me/albums/:albumId", authenticate, album.removeAlbum);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "UnauthorizedError"
  ) {
    return res.status(401).json({ message: "Invalid token" });
  }
  console.error(error);
  res.status(500).json({ message: "Internal server error" });
});

export default httpServerHandler({ port });