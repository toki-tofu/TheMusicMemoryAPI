import type { Response } from "express";
import type { Request as AuthRequest } from "express-jwt";
import { prisma } from "../db";

function authenticatedUserId(req: AuthRequest): number | null {
  // express-jwt place les informations du token dans req.auth.
  const authUser = req.auth as { id: number } | undefined;
  return authUser ? authUser.id : null;
}

export async function getMyAlbums(req: AuthRequest, res: Response) {
  // Ne retourne que les albums associes a l'utilisateur authentifie.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const albums = await prisma.userAlbum.findMany({
    where: { userId },
    include: { album: true },
    orderBy: { createdAt: "desc" },
  });

  return res.json({ albums });
}

export async function saveAlbum(req: AuthRequest, res: Response) {
  // Cree ou met a jour l'association utilisateur-album sans dupliquer l'album externe.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const { albumId, rating } = req.body as {
    albumId?: unknown;
    rating?: unknown;
  };

  if (typeof albumId !== "string" || albumId.trim().length === 0 || albumId.length > 255) {
    return res.status(400).json({ message: "A valid albumId is required" });

  }

  if (rating !== undefined && (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  )) {
    return res.status(400).json({ message: "Rating must be an integer between 1 and 5" });
  }

  await prisma.externalAlbum.upsert({
    // L'album externe est cree une seule fois; ses metadonnees ne sont pas copiees.
    where: { albumId: albumId.trim() },
    create: { albumId: albumId.trim() },
    update: {},

  });

  const album = await prisma.userAlbum.upsert({
    // Cette cle composite empeche un utilisateur d'enregistrer deux fois le meme album.
    where: {
      userId_albumId: {
        userId,
        albumId: albumId.trim(),
      },
    },
    create: {
      userId,
      albumId: albumId.trim(),
      rating: typeof rating === "number" ? rating : null,
    },
    update: {
      rating: typeof rating === "number" ? rating : undefined,
    },
    include: { album: true },
  });

  return res.status(201).json({ album });
}

export async function rateAlbum(req: AuthRequest, res: Response) {
  // Modifie la note uniquement si l'album appartient deja a cet utilisateur.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const albumId = typeof req.params.albumId === "string" ? req.params.albumId : "";
  if (!albumId) {
    return res.status(400).json({ message: "A valid albumId is required" });
  }
  const { rating } = req.body as { rating?: unknown };

  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return res.status(400).json({ message: "Rating must be an integer between 1 and 5" });
  }

  try {
    const album = await prisma.userAlbum.update({
      where: {
        userId_albumId: { userId, albumId },
      },
      data: { rating },
      include: { album: true },
    });
    return res.json({ album });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return res.status(404).json({ message: "Album not found in your library" });
    }
    throw error;
  }
}

export async function removeAlbum(req: AuthRequest, res: Response) {
  // Retire uniquement l'association personnelle, pas l'album externe partage.
  const userId = authenticatedUserId(req);
  if (userId === null) {
    return res.status(401).json({ message: "Unauthenticated" });
  }

  const albumId = typeof req.params.albumId === "string" ? req.params.albumId : "";
  if (!albumId) {
    return res.status(400).json({ message: "A valid albumId is required" });
  }

  try {
    await prisma.userAlbum.delete({
      where: {
        userId_albumId: { userId, albumId },
      },

    });
    return res.status(204).send();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return res.status(404).json({ message: "Album not found in your library" });
    }
    throw error;
  }
}