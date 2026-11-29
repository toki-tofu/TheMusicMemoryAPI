import { env } from "cloudflare:workers";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import validator from "validator";
import type { Request, Response } from "express";
import type { Request as AuthRequest } from "express-jwt";
import { prisma } from "../db";

function publicUser(user: { id: number; login: string; recoveryEmail: string }) {
  // Cette projection empeche l'envoi du mot de passe hash aux clients.
  return {
    id: user.id,
    login: user.login,
    recoveryEmail: user.recoveryEmail,
  };
}

export async function signup(req: Request, res: Response) {
  // Cree le compte apres validation des champs et hachage du mot de passe.
  const { login, recoveryEmail, password } = req.body as {
    login?: unknown;
    recoveryEmail?: unknown;
    password?: unknown;
  };

  if (
    typeof login !== "string" ||
    typeof recoveryEmail !== "string" ||
    typeof password !== "string"
  ) {
    return res.status(400).json({ message: "login, recoveryEmail and password are required" });
  }

  if (login.trim().length < 3 || login.trim().length > 100) {
    return res.status(400).json({ message: "Login must contain between 3 and 100 characters" });
  }

  if (!validator.isEmail(recoveryEmail)) {
    return res.status(400).json({ message: "Invalid recovery email" });
  }

  if (password.length < 8 || password.length > 100) {
    return res.status(400).json({ message: "Password must contain between 8 and 100 characters" });
  }

  try {
    const user = await prisma.user.create({
      data: {
        login: login.trim(),
        recoveryEmail: recoveryEmail.trim().toLowerCase(),
        password: await bcrypt.hash(password, 10),
      },
    });

    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return res.status(409).json({ message: "Login or recovery email already exists" });
    }
    throw error;
  }
}

export async function signin(req: Request, res: Response) {
  // Verifie les identifiants puis retourne un JWT portant l'identifiant utilisateur.
  const { login, password } = req.body as {
    login?: unknown;
    password?: unknown;
  };

  if (typeof login !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "login and password are required" });
  }

  const user = await prisma.user.findUnique({
    where: { login: login.trim() },
  });

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ message: "Invalid login or password" });
  }

  const secret = env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ message: "JWT_SECRET is not configured" });
  }

  const token = jwt.sign({ id: user.id }, secret, {
    expiresIn: "7d",
  });

  return res.json({
    user: publicUser(user),
    token,
  });
}

export async function me(req: AuthRequest, res: Response) {
  // Retourne uniquement les informations publiques associees au token valide.
  const authUser = req.auth as { id: number } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const user = await prisma.user.findUnique({
    where: { id: authUser.id },
  });

  if (!user) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  return res.json({ user: publicUser(user) });
}

export async function updateMe(req: AuthRequest, res: Response) {
  // Permet de modifier l'e-mail de recuperation ou le mot de passe du compte courant.
  const authUser = req.auth as { id: number } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const { recoveryEmail, password } = req.body as {
    recoveryEmail?: unknown;
    password?: unknown;
  };

  const data: { recoveryEmail?: string; password?: string } = {};

  if (recoveryEmail !== undefined) {
    if (typeof recoveryEmail !== "string" || !validator.isEmail(recoveryEmail)) {
      return res.status(400).json({ message: "Invalid recovery email" });
    }
    data.recoveryEmail = recoveryEmail.trim().toLowerCase();
  }

  if (password !== undefined) {
    if (typeof password !== "string" || password.length < 8 || password.length > 100) {
      return res.status(400).json({ message: "Password must contain between 8 and 100 characters" });
    }
    data.password = await bcrypt.hash(password, 10);
  }

  if (Object.keys(data).length === 0) {
    return res.status(400).json({ message: "No supported field to update" });
  }

  try {
    const user = await prisma.user.update({
      where: { id: authUser.id },
      data,
    });
    return res.json({ user: publicUser(user) });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return res.status(409).json({ message: "Recovery email already exists" });
    }
    throw error;
  }
}

export async function deleteMe(req: AuthRequest, res: Response) {
  // Supprime le compte, les associations sont retirees grace au ON DELETE CASCADE.
  const authUser = req.auth as { id: number } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  await prisma.user.delete({
    where: { id: authUser.id },
  });

  return res.status(204).send();
}
