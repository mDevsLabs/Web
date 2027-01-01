# Invariants d'exploitation

> Document d'invariants applicatifs. Conformément aux règles de confidentialité
> du dépôt, aucun détail sensible d'infrastructure (fournisseurs, dimensionnement,
> adresses internes, topologie réseau ou moteurs sous-jacents) n'est consigné ici.

## 1. Bypass cron local

Les routes `app/api/cron/**` sont strictement fermées par défaut
(`lib/security/cron-auth.ts`). Le contournement local n'est autorisé que si
**deux** conditions sont réunies :

1. `ALLOW_LOCAL_CRON_BYPASS=true` ;
2. l'hôte de la requête est une boucle locale (`localhost`, `127.0.0.1`, `::1`).

Sans `CRON_SECRET`, tout environnement déployé refuse les appels. Ne jamais
activer le contournement sur un environnement partagé.

## 2. Résolution d'adresse client (`TRUSTED_PROXY_COUNT`)

`getClientIp` (`lib/net/client-ip.ts`) lit la k-ième entrée de
`x-forwarded-for` en partant de la fin, avec `k = TRUSTED_PROXY_COUNT`
(entier ≥ 1, défaut `1`).

Un compteur trop petit regroupe plusieurs clients dans le même quota de débit ;
un compteur trop grand lit une entrée forgée par le client. En cas d'en-tête
invalide ou trop court, le mécanisme se replie en mode fermé sur `x-real-ip`
puis `unknown`.

## 3. Variables obligatoires en production

| Variable | Rôle applicatif | Conséquence si absente |
|---|---|---|
| `DATABASE_URL` | Stockage persistant principal | Application inutilisable |
| `REDIS_URL` | Révocation distribuée des sessions et limitation de débit partagée | Jetons révoqués acceptés jusqu'à expiration ; limites non partagées |
| `MAI_JWT_SECRET` | Signature HS256 des sessions | Sessions non vérifiables en chemin rapide |
| `CRON_SECRET` | Authentification des tâches planifiées | Routes planifiées refusées |
| `MCP_ENCRYPTION_KEY` | Coffre de chiffrement des secrets (intégrations et MCP) | Connexions illisibles, coffre non configuré |

Toutes ces variables doivent être définies dans le même environnement d'exécution
que l'application.
