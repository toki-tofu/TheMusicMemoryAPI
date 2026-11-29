# TheMusicMemory

## Base de donnees

Le schema Prisma est dans [`prisma/schema.prisma`](prisma/schema.prisma). En
production comme en local, les donnees sont dans Cloudflare D1. Les migrations
SQL utilisees par Wrangler sont dans `migrations`.

La base contient :

- `User` : identifiant, login, e-mail de recuperation et mot de passe hache ;
- `ExternalAlbum` : identifiant d'album provenant de l'API musicale ;
- `UserAlbum` : association personnelle entre un compte et un album, avec une
  note de 1 a 5.

`UserAlbum` utilise la cle composite `(userId, albumId)`. Les informations
musicales externes ne sont pas dupliquees dans la base.

## Tester l'API en local

Installe Bun et Node.js 22.12 ou plus recent (requis par Wrangler), puis :

```bash
bun install
bun run db:generate
copy .dev.vars.example .dev.vars
bun run db:migrate:local
bun run api
```

L'API locale est disponible sur `http://localhost:8787`. Le fichier `.dev.vars`
contient les valeurs locales des secrets et ne doit pas etre publie. La base
D1 locale est conservee sous `.wrangler/`.

## Deployer l'API sur Cloudflare Workers

1. Cree une base D1 nommee `themusicmemory-db` dans le tableau de bord Cloudflare.
2. Remplace `database_id` dans `wrangler.jsonc` par l'identifiant de cette base.
3. Dans un terminal connecte au compte Cloudflare, applique la migration et
   enregistre les secrets :

   ```bash
   bun run db:migrate:remote
   node node_modules/wrangler/bin/wrangler.js secret put APP_API_KEY
   node node_modules/wrangler/bin/wrangler.js secret put JWT_SECRET
   node node_modules/wrangler/bin/wrangler.js secret put CORS_ORIGIN
   ```

   `APP_API_KEY` est utilisee uniquement par le serveur PHP et doit rester
   secrete. `JWT_SECRET` doit aussi etre une valeur aleatoire longue.
   `CORS_ORIGIN` doit etre l'origine Pages exacte du site, par exemple
   `https://mon-site.pages.dev`.
4. Publie l'API avec `bun run api:deploy`.

`GET /health` est public. Toutes les autres routes necessitent l'en-tete
`X-API-Key`, utilise cote serveur PHP uniquement. En plus de cette cle,
`/me` et `/me/albums` necessitent le JWT propre a l'utilisateur :

```text
X-API-Key: <cle-secrete-du-serveur>
Authorization: Bearer <token>
```

Les routes sont `POST /signup`, `POST /signin`, `GET/PATCH/DELETE /me` et
`GET/POST/PATCH/DELETE /me/albums`. Le navigateur ne doit jamais recevoir
`APP_API_KEY` ou `JWT_SECRET` ; le serveur PHP appelle l'API et transmet le JWT
de l'utilisateur aux routes privees.

## Relier le site PHP

L'interface du site est geree dans son propre projet PHP. Ce depot ne contient
que l'API TypeScript ; le serveur PHP doit l'appeler avec `X-API-Key`, puis
transmettre le JWT de l'utilisateur pour les routes privees.
