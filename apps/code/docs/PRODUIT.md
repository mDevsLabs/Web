# Produit : forfaits, quota et API

Ce que la plateforme mAI applique à mAI Code. Le code de référence est **hors
de `apps/code`** : il vit dans l'application Next de la racine mAI. Une valeur
citée ici doit se vérifier dans ce code, pas dans ce document.

| Sujet                        | Autorité                                                               |
| ---------------------------- | ---------------------------------------------------------------------- |
| Forfaits, quota hebdomadaire | `lib/plans/tier-limits.ts`, `lib/auth/plan.ts`                         |
| Contrôle du quota, erreurs   | `lib/chat/auth.ts` (`enforceChatRateLimit`, `enforceWeeklyTokenQuota`) |
| Routes `/api/code`           | `app/api/code/**`                                                      |
| Jeton porteur                | `lib/code/auth-bearer.ts`                                              |
| Relais de réponse            | `lib/code/chat-proxy.ts`                                               |

## 1. Forfaits

Quatre forfaits, un vocabulaire unique : `free | plus | pro | max`, rang 0 → 3.
`normalizeTierKey` ramène l'alias backend `gratuit` à `free` et **retombe sur
`free`** pour toute valeur inconnue : un forfait illisible ne donne jamais de
privilège.

Le forfait du compte décide de deux choses dans mAI Code :

1. **les modèles accessibles** (`isModelAllowedForTier`, `lib/ai/registry/tiers.ts`) ;
2. **le quota hebdomadaire de jetons** (`getTierChatWeeklyLimit`).

Un modèle demandé hors du forfait est refusé. Le client ne « bascule » pas en
silence sur un autre modèle ou sur une clé d'instance.

## 2. Quota hebdomadaire

- L'unité est le **jeton hebdomadaire** (`weekly_usage.tokens_used`), avec les
  jetons de raisonnement comptés par `resolveBillableTotal`.
- Le contrôle est **serveur**, à chaque appel de complétion :
  `enforceChatRateLimit` (débit) puis `enforceWeeklyTokenQuota` (volume).
- Codes d'erreur rendus au client :
  - `quota_exceeded` : limite atteinte, avec `limit`, `used`, `resetAt` et
    `upgradeUrl` quand ils sont connus ;
  - `service_unavailable` : le quota n'a pas pu être lu (base indisponible).
- **Le client ne compte rien.** Il lit `GET /api/code/usage` pour l'affichage et
  n'appelle aucune route de journalisation : un second compteur côté client
  ferait un double comptage.

## 3. Authentification

Flux OTP mAI, servi par les routes Next (`app/api/code/auth/**`) :

| Étape                            | Route                                 |
| -------------------------------- | ------------------------------------- |
| Connexion (email ou identifiant) | `POST /api/code/auth/login`           |
| Vérification du code             | `POST /api/code/auth/verify-login`    |
| Deuxième facteur TOTP            | `POST /api/code/auth/verify-totp`     |
| Inscription                      | `POST /api/code/auth/register`        |
| Vérification de l'inscription    | `POST /api/code/auth/verify-register` |
| Renvoi d'un code                 | `POST /api/code/auth/resend-code`     |
| Déconnexion                      | `POST /api/code/auth/logout`          |

Les routes `/v1/*` et `/usage` exigent un **jeton porteur**
(`Authorization: Bearer …`, `requireCodeBearerUser`). Sans jeton valide, la
réponse est un refus explicite : aucune route ne retombe sur un compte de
service.

Côté client (`packages/auth`) :

- le jeton vient de `MAI_SESSION_TOKEN` ou du fichier de passation écrit par
  mAI Desktop (`0600`) ;
- la base d'API est `MAI_CODE_API_BASE` / `MAI_API_BASE` / `MAI_API_URL`,
  défaut `https://mai-officiel.vercel.app/api/code` ;
- les variables de clés tierces héritées sont supprimées au démarrage
  (`sanitizeThirdPartyProviderEnv`).

## 4. Routes servies

| Route                           | Méthode | Rôle                                                       |
| ------------------------------- | ------- | ---------------------------------------------------------- |
| `/api/code/auth/*`              | `POST`  | Connexion, inscription, vérification, renvoi, déconnexion. |
| `/api/code/usage`               | `GET`   | Forfait et quota hebdomadaire du compte.                   |
| `/api/code/v1/models`           | `GET`   | Catalogue filtré par le forfait.                           |
| `/api/code/v1/chat/completions` | `POST`  | Complétion compatible OpenAI.                              |

La route de complétion applique : jeton porteur, limite de débit, quota
hebdomadaire, lecture bornée du corps (**8 Mo**), validation du modèle contre le
catalogue et le forfait, puis relais de la réponse en flux. `maxDuration` vaut
**300 s**.

**Écart connu** : `docs/4-code/README.md` annonce aussi
`POST /api/code/v1/responses`. Cette route **n'existe pas** dans
`app/api/code/` : seul `chat/completions` est servi. Le client mAI Code parle
donc uniquement le protocole des complétions.

## 5. Modèles

- Le catalogue vient de `GET /api/code/v1/models`, filtré par le forfait.
- Les alias souverains de la plateforme (`mai-2`, `mai-2-mini`, `mai-2.5-omni`)
  sont routés côté serveur vers les backends configurés
  (`MAI_BACKING_MODELS`, `resolveOpenRouterModelId`).
- Le client garde un **repli local** de ces trois identifiants
  (`packages/auth/src/models.ts`) pour rester utilisable hors ligne. Ce repli ne
  donne aucun droit : le serveur refuse un modèle que le forfait n'autorise pas.

## 6. Mise à jour

- CLI : `mai upgrade` / `mai update`.
- Interface : commande `/update`.
- Source : releases GitHub du dépôt mAI (`mDevsLabs/Web`), pas les serveurs
  amont. Voir `packages/cli/src/services/updater.ts`.

## 7. Ce que la plateforme ne fait pas

- Aucun fournisseur d'IA tiers n'est exposé, aucune clé tierce n'est lue.
- Aucun quota n'est calculé côté client.
- Aucune route `/api/code` ne contourne le forfait pour un administrateur : le
  contrôle est le même pour tous les comptes.
