import type { Response } from "express";
import type { Request as AuthRequest } from "express-jwt";
import { prisma } from "../db";
import type { Prisma } from "../generated/prisma/client";
import {
  isPlainObject,
  validateAlbumId,
  validateRating,
} from "../utils/validation";

const USER_ALBUM_SELECT = {
  userId: true,
  albumId: true,
  rating: true,
  createdAt: true,
  updatedAt: true,
  album: {
    select: {
      albumId: true,
      createdAt: true,
      updatedAt: true,
    },
  },
} satisfies Prisma.UserAlbumSelect;

function authenticatedUserId(req: AuthRequest): number | null {
  // express-jwt place les informations du token dans req.auth.
  const authUser = req.auth as { id: number } | undefined;
  return authUser ? authUser.id : null;
}

export async function getMyAlbums(req: AuthRequest, res: Response) {
  // Ne retourne que les albums associés à l'utilisateur authentifié.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  const albums = await prisma.userAlbum.findMany({
    where: { userId },
    select: USER_ALBUM_SELECT,
    orderBy: { createdAt: "desc" },
  });

  return res.json({ albums });
}

export async function saveAlbum(req: AuthRequest, res: Response) {
  // Crée ou met à jour l'association utilisateur-album sans dupliquer l'album externe.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Un objet JSON est requis dans le corps de la requête" });
  }

  const albumIdResult = validateAlbumId(req.body.albumId);
  if (!albumIdResult.ok) {
    return res.status(400).json({ message: albumIdResult.message });
  }

  let ratingValue: number | undefined;
  if (req.body.rating !== undefined) {
    const ratingResult = validateRating(req.body.rating);
    if (!ratingResult.ok) {
      return res.status(400).json({ message: ratingResult.message });
    }
    ratingValue = ratingResult.value;
  }

  await prisma.externalAlbum.upsert({
    // L'album externe est créé une seule fois ; ses métadonnées ne sont pas copiées.
    where: { albumId: albumIdResult.value },
    create: { albumId: albumIdResult.value },
    update: {},
    select: { albumId: true },
  });

  const album = await prisma.userAlbum.upsert({
    // Cette clé composite empêche un utilisateur d'enregistrer deux fois le même album.
    where: {
      userId_albumId: {
        userId,
        albumId: albumIdResult.value,
      },
    },
    create: {
      userId,
      albumId: albumIdResult.value,
      rating: ratingValue ?? null,
    },
    update: {
      rating: ratingValue,
    },
    select: USER_ALBUM_SELECT,
  });

  return res.status(201).json({ album });
}

export async function rateAlbum(req: AuthRequest, res: Response) {
  // Modifie la note uniquement si l'album appartient déjà à cet utilisateur.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  const albumIdResult = validateAlbumId(req.params.albumId);
  if (!albumIdResult.ok) {
    return res.status(400).json({ message: albumIdResult.message });
  }

  if (!isPlainObject(req.body)) {
    return res.status(400).json({ message: "Un objet JSON est requis dans le corps de la requête" });
  }

  const ratingResult = validateRating(req.body.rating);
  if (!ratingResult.ok) {
    return res.status(400).json({ message: ratingResult.message });
  }

  try {
    const album = await prisma.userAlbum.update({
      where: {
        userId_albumId: { userId, albumId: albumIdResult.value },
      },
      data: { rating: ratingResult.value },
      select: USER_ALBUM_SELECT,
    });
    return res.json({ album });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return res.status(404).json({ message: "Album introuvable dans votre bibliothèque" });
    }
    throw error;
  }
}

export async function removeAlbum(req: AuthRequest, res: Response) {
  // Retire uniquement l'association personnelle, pas l'album externe partagé.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Non authentifié" });
  }

  const albumIdResult = validateAlbumId(req.params.albumId);
  if (!albumIdResult.ok) {
    return res.status(400).json({ message: albumIdResult.message });
  }

  try {
    await prisma.userAlbum.delete({
      where: {
        userId_albumId: { userId, albumId: albumIdResult.value },
      },
      select: { userId: true, albumId: true },
    });
    return res.status(204).send();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return res.status(404).json({ message: "Album introuvable dans votre bibliothèque" });
    }
    throw error;
  }
}
