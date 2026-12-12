# Invariants d'exploitation (document interne)

> Ce fichier n'est pas de la documentation produit. Il décrit des paramètres
> d'infrastructure dont la connaissance facilite une attaque ou un déni de
> service. Il reste versionné avec le dépôt, mais n'est pas publié par le site
> ni par l'application.

## 1. Neon

- Projet : `ep-old-fog`, offre gratuite (100 CU-hours/mois).
- Compute : 0,25 CU, auto-suspend après 5 minutes d'inactivité.
- Toute requête SQL isolée prolonge la fenêtre d'activité d'au moins 5 minutes.
  C'est la raison des règles « ne pas réveiller Neon » d'AGENTS.md §10.
- Le pooler et le driver HTTP sont décrits dans
  `lib/db/queries/connection.ts` et `lib/vibe/server/db.ts`.

## 2. Bypass cron local

Les routes `app/api/cron/**` sont fail-closed (`lib/security/cron-auth.ts`).
Le bypass local n'est autorisé que si **deux** conditions sont réunies :

1. `ALLOW_LOCAL_CRON_BYPASS=true` ;
2. l'hôte de la requête est une boucle locale (`localhost`, `127.0.0.1`, `::1`).

Sans `CRON_SECRET`, tout environnement déployé (`NODE_ENV=production`,
`VERCEL*`, `CI`, `STAGING`) refuse. Ne jamais activer le bypass sur un
environnement partagé.

## 3. Topologie proxy

`getClientIp` (`lib/net/client-ip.ts`) lit la k-ième entrée de
`x-forwarded-for` en partant de la fin, avec `k = TRUSTED_PROXY_COUNT`
(entier ≥ 1, défaut `1`).

- Vercel ajoute une entrée : garder `1`.
- Derrière Nginx seul : `1`.
- Derrière Cloudflare **puis** Nginx : `2`.

Un compteur trop petit fait partager un seau de rate-limit à tous les clients
(ou lit l'IP d'un proxy) ; un compteur trop grand lit une entrée forgée par le
client. Le décalage est fail-closed : entrée non-IP ou liste trop courte ⇒
repli sur `x-real-ip`, puis `unknown`.

## 4. Variables obligatoires en production

| Variable | Rôle | Conséquence si absente |
|---|---|---|
| `DATABASE_URL` | Postgres Neon | application inutilisable |
| `REDIS_URL` | révocation de session, rate-limit partagé | jetons révoqués acceptés jusqu'à expiration ; limites multipliées par le nombre d'instances |
| `MAI_JWT_SECRET` | signature HS256 des sessions | sessions non vérifiables ; le proxy retombe sur le contrôle structurel |
| `CRON_SECRET` | authentification des ticks | routes cron refusées (fail-closed) |
| `MCP_ENCRYPTION_KEY` | coffre de secrets (intégrations, MCP) | connexions illisibles, « coffre non configuré » |

Vérifier ces variables dans le **même environnement** que l'application Next.
