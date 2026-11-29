import { env } from "cloudflare:workers";
import type { NextFunction, Response } from "express";
import { expressjwt } from "express-jwt";
import type { Request as AuthRequest } from "express-jwt";
import { prisma } from "../db";

export const authenticate = [
  // Verifie la signature du Jeton avant d'autoriser une route protegee.
  expressjwt({
    secret: env.JWT_SECRET,
    algorithms: ["HS256"],
  }),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    // Le jeton contient l'identifiant interne; on confirme que l'utilisateur existe.
    const userId = Number(req.auth?.id);
    if (!Number.isInteger(userId)) {
      return res.status(401).json({ message: "Invalid token" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        login: true,
        recoveryEmail: true,
      },
    });

    if (!user) {
      return res.status(401).json({ message: "Invalid token" });
    }

    req.auth = user;
    next();
  },
];
