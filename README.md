# TheMusicMemoryAPI

API TypeScript pour le site TheMusicMemory. Elle tourne sur Cloudflare Workers
et utilise Cloudflare D1 pour stocker les comptes et les bibliotheques
d'albums personnelles.

Le code de l'application se trouve dans [`TheMusicMemoryAPI/`](./TheMusicMemoryAPI/).
Les commandes ci-dessous doivent etre lancees depuis ce dossier.

Lien de notre site web reliée à ce projet https://github.com/toki-tofu/TheMusicMemory

## Routes

L'API est actuellement déployé sous cloudflare à cette adresse : themusicmemory-api.toki2tofu.workers.dev

### Authentification

Toutes les routes sauf `GET /health` necessitent l'en-tete `X-API-Key`.
Cette cle identifie le serveur qui appelle l'API et est fourni sur demande(me contacter);

Les routes `/me` et `/me/albums` necessitent egalement le JWT obtenu avec
`POST /signin` qui identifie la connexion utilisateur :

Le JWT expire apres 7 jours. Les routes de compte et de bibliotheque operent
uniquement sur l'utilisateur identifié par ce JWT.

### Disponibilite

| Methode | Route | Authentification | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Aucune | Verifie que l'API repond. Renvoie `200` et `{ "status": "ok" }`. |

### Comptes

| Methode | Route | Authentification | Corps JSON |
| --- | --- | --- | --- |
| `POST` | `/signup` | `X-API-Key` | `{"login":"...", "password":"..."}` |
| `POST` | `/signin` | `X-API-Key` | `{"login":"...", "password":"..."}` |
| `GET` | `/me` | `X-API-Key` + JWT | Aucun |
| `PATCH` | `/me` | `X-API-Key` + JWT | `{"password":"..."}` |
| `DELETE` | `/me` | `X-API-Key` + JWT | Aucun |

- `POST /signup` cree un compte et renvoie `201` avec `{ "user": ... }`.
  Le login doit faire de 3 a 100 caracteres et le mot de passe de 8 a 100
  caracteres. Le mot de passe est haché avant d'etre stocké. Cette route ne
  renvoie pas de JWT; appelez ensuite `/signin`.
- `POST /signin` renvoie `200` avec `{ "user": ..., "token": "..." }` si les
  identifiants sont valides.
- `GET /me` renvoie les informations du compte courant, sans le mot de passe.
- `PATCH /me` permet de modifier le mot de passe.
- `DELETE /me` supprime le compte et ses associations d'albums; renvoie `204`.

### Bibliotheque d'albums

| Methode | Route | Authentification | Corps JSON |
| --- | --- | --- | --- |
| `GET` | `/me/albums` | `X-API-Key` + JWT | Aucun |
| `POST` | `/me/albums` | `X-API-Key` + JWT | `{"albumId":"...", "rating":4}` (`rating` facultatif) |
| `PATCH` | `/me/albums/:albumId` | `X-API-Key` + JWT | `{"rating":4}` |
| `DELETE` | `/me/albums/:albumId` | `X-API-Key` + JWT | Aucun |

- `GET /me/albums` renvoie les albums de l'utilisateur avec leurs identifiants
  externes et leurs notes.
- `POST /me/albums` ajoute un album a la bibliotheque ou met a jour son
  association existante. `rating`, s'il est fourni, doit etre un entier de 1 a
  5. La reponse est `201` avec `{ "album": ... }`.
- `PATCH /me/albums/:albumId` modifie la note d'un album deja dans la
  bibliotheque. La reponse est `200` avec `{ "album": ... }`.
- `DELETE /me/albums/:albumId` retire l'association de la bibliotheque de
  l'utilisateur, sans supprimer l'album partage. La reponse est `204`.

### Limites de requetes

Toutes les routes protegees par `X-API-Key` sont soumises a un rate limiting
(stocke dans Cloudflare D1) avec les en-tetes `RateLimit-Limit`,
`RateLimit-Remaining` et `RateLimit-Reset` :

- Global API (apres verification `X-API-Key`, par adresse IP) : **300 requetes / minute** ;
- Routes authentifiees `/me` et `/me/albums` (par utilisateur JWT) : **120 requetes / minute** ;
- `POST /signup` : **5 tentatives / 15 minutes** par couple `(IP, login)` (avec plafond reseau de **50 tentatives / 15 minutes** par IP) ;
- `POST /signin` : **10 tentatives / 15 minutes** par couple `(IP, login)` (avec plafond reseau de **100 tentatives / 15 minutes** par IP) ;
- `PATCH /me` et `DELETE /me` : **10 requetes / 15 minutes** par utilisateur JWT.

### Reponses d'erreur courantes

- `400 Bad Request` : champs manquants ou invalides, note hors de l'intervalle
  1-5.
- `401 Unauthorized` : cle API ou JWT manquant/invalide, ou mauvais login/mot
  de passe.
- `404 Not Found` : album absent de la bibliotheque de l'utilisateur.
- `409 Conflict` : login deja utilise.
- `500 Internal Server Error` : erreur interne du serveur ou de la base. Les
  routes qui attendent un corps JSON doivent en recevoir un; un corps totalement
  absent peut actuellement provoquer cette reponse.

## Donnees actuellement gérées

- `User` : identifiant interne, login et mot de passe hache.
- `ExternalAlbum` : identifiant d'album fourni par une API musicale externe.
- `UserAlbum` : association entre un compte et un album, avec sa note
  personnelle de 1 a 5.

Les tables et leurs relations sont definies dans
[`TheMusicMemoryAPI/prisma/schema.prisma`](./TheMusicMemoryAPI/prisma/schema.prisma);
la migration D1 est dans
[`TheMusicMemoryAPI/migrations/`](./TheMusicMemoryAPI/migrations/).
Les metadonnees musicales, les morceaux, les artistes, les images et les
dossiers personnels ne sont pas encore geres par les routes actuelles.

## Tester en local

Prerequis : Bun et Node.js 22.12 ou plus recent. Depuis la racine du depot :

```powershell
Set-Location .\TheMusicMemoryAPI
bun install
bun run db:generate
Copy-Item .dev.vars.example .dev.vars
bun run db:migrate:local
bun run api
```

L'API locale est disponible sur `http://localhost:8787`. Le fichier `.dev.vars`
contient les secrets de developpement; ne le publiez pas.

