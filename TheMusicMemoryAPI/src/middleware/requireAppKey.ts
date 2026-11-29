import { env } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

export const requireAppKey: RequestHandler = (req, res, next) => {
  const providedKey = req.get("x-api-key");
  if (!providedKey) {
    return res.status(401).json({ message: "Invalid API key" });
  }

  const providedBytes = Buffer.from(providedKey);
  const expectedBytes = Buffer.from(env.APP_API_KEY);
  if (
    providedBytes.length !== expectedBytes.length ||
    !timingSafeEqual(providedBytes, expectedBytes)
  ) {
    return res.status(401).json({ message: "Invalid API key" });
  }

  next();
};
