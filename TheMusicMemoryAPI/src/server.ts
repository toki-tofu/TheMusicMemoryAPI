import "dotenv/config";
import cors from "cors";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { authenticate } from "./middleware/auth";
import * as user from "./requestHandlers/user";
import * as album from "./requestHandlers/album";

const app = express();
const port = Number(process.env.PORT ?? 3000);

app.use(cors());
app.use(express.json());

// Route simple permettant de verifier que le serveur HTTP fonctionne.
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/signup", user.signup);
app.post("/signin", user.signin);

app.get("/me", authenticate, user.me);
app.patch("/me", authenticate, user.updateMe);
app.delete("/me", authenticate, user.deleteMe);

app.get("/me/albums", authenticate, album.getMyAlbums);
app.post("/me/albums", authenticate, album.saveAlbum);
app.patch("/me/albums/:albumId", authenticate, album.rateAlbum);
app.delete("/me/albums/:albumId", authenticate, album.removeAlbum);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ message: "Internal server error" });
});

app.listen(port, () => {
  console.log(`TheMusicMemory API listening on port ${port}`);
});
