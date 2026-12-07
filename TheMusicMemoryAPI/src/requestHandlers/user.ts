import { env } from "cloudflare:workers";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import type { Request as AuthRequest } from "express-jwt";
import { prisma } from "../db";
import type { Prisma } from "../generated/prisma/client";
import {
  isPlainObject,
  validateLogin,
  validatePasswordStrength,
} from "../utils/validation";

const PUBLIC_USER_SELECT = {
  id: true,
  login: true,
} satisfies Prisma.UserSelect;

export async function signup(req: Request, res: Response) {
  // Crée le compte après validation des champs et hachage du mot de passe.
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Un objet JSON est requis dans le corps de la requête" });
  }

  const loginResult = validateLogin(req.body.login);
  if (!loginResult.ok) {
    return res.status(400).json({ message: loginResult.message });
  }

  const passwordResult = validatePasswordStrength(
    req.body.password,
    loginResult.value,
  );
  if (!passwordResult.ok) {
    return res.status(400).json({ message: passwordResult.message });
  }

  try {
    const user = await prisma.user.create({
      data: {
        login: loginResult.value,
        password: await bcrypt.hash(passwordResult.value, 10),
      },
      select: PUBLIC_USER_SELECT,
    });

    return res.status(201).json({ user });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return res.status(409).json({ message: "Cet identifiant existe déjà" });
    }
    throw error;
  }
}

export async function signin(req: Request, res: Response) {
  // Vérifie les identifiants puis retourne un JWT portant l'identifiant utilisateur.
  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Un objet JSON est requis dans le corps de la requête" });
  }

  const { login, password } = req.body;
  if (typeof login !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "L'identifiant et le mot de passe sont requis" });
  }

  const user = await prisma.user.findUnique({
    where: { login: login.trim() },
    select: {
      id: true,
      login: true,
      password: true,
    },
  });

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ message: "Identifiant ou mot de passe invalide" });
  }

  const secret = env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ message: "JWT_SECRET n'est pas configuré" });
  }

  const token = jwt.sign({ id: user.id }, secret, {
    expiresIn: "7d",
  });

  return res.json({
    user: {
      id: user.id,
      login: user.login,
    },
    token,
  });
}

export async function me(req: AuthRequest, res: Response) {
  // Retourne uniquement les informations publiques associées au token valide.
  const authUser = req.auth as { id: number; login?: string } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  const user = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: PUBLIC_USER_SELECT,
  });

  if (!user) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  return res.json({ user });
}

export async function updateMe(req: AuthRequest, res: Response) {
  // Permet de modifier le mot de passe du compte courant.
  const authUser = req.auth as { id: number; login?: string } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Un objet JSON est requis dans le corps de la requête" });
  }

  const { password } = req.body;
  if (password === undefined) {
    return res.status(400).json({ message: "Aucun champ pris en charge à mettre à jour" });
  }

  const passwordResult = validatePasswordStrength(password, authUser.login);
  if (!passwordResult.ok) {
    return res.status(400).json({ message: passwordResult.message });
  }

  const user = await prisma.user.update({
    where: { id: authUser.id },
    data: {
      password: await bcrypt.hash(passwordResult.value, 10),
    },
    select: PUBLIC_USER_SELECT,
  });

  return res.json({ user });
}

export async function deleteMe(req: AuthRequest, res: Response) {
  // Supprime le compte, les associations sont retirées grâce au ON DELETE CASCADE.
  const authUser = req.auth as { id: number } | undefined;
  if (!authUser) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  await prisma.user.delete({
    where: { id: authUser.id },
    select: { id: true },
  });

  return res.status(204).send();
}
