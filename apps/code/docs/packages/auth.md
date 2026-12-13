# `auth` — `@mdevs/mai-auth`

Pont d'authentification mAI pour tout le dépôt : base d'API, lecture du jeton
de session, stockage local, nettoyage des variables tierces, catalogue de
modèles de repli.

|             |                                       |
| ----------- | ------------------------------------- |
| Dossier     | `packages/auth`                       |
| Typecheck   | `bun run typecheck`                   |
| Tests       | `bun run test` (`test/auth.test.ts`)  |
| Publication | privé (`private: true`), pas de build |

## Structure

| Fichier            | Rôle                                                                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-base.ts`      | `DEFAULT_MAI_CODE_API_BASE`, `getMaiCodeApiBase`, `getMaiCodeApiV1Base` ; surcharges `MAI_CODE_API_BASE` / `MAI_API_BASE` / `MAI_API_URL`, suffixe `/api/code` ajouté si absent. |
| `session-token.ts` | `readSessionTokenFromHandoff`, `validateMaiSessionToken` : jeton par `MAI_SESSION_TOKEN` ou fichier de passation.                                                                |
| `store.ts`         | Stockage du jeton (`0600`, dossier `0700`), `MAI_SESSION_FILE` pour forcer un chemin.                                                                                            |
| `models.ts`        | `DEFAULT_MAI_MODELS` (`mai-2`, `mai-2-mini`, `mai-2.5-omni`), `DEFAULT_MAI_MODEL_ID`, normalisation du catalogue.                                                                |
| `env-sanitize.ts`  | `sanitizeThirdPartyProviderEnv` : supprime les clés OpenAI, Anthropic, Google, OpenRouter, Groq, etc.                                                                            |
| `errors.ts`        | Erreurs partagées du client d'authentification.                                                                                                                                  |

## Commandes

```bash
bun run test
bun run typecheck
```

## Règles et pièges

- **Un jeton ne se journalise jamais** et ne s'écrit pas dans un fichier suivi.
- La lecture du fichier de passation ne supprime pas le fichier : mAI Desktop
  s'en charge au bout de 120 s.
- Le repli de modèles sert uniquement à l'affichage hors ligne ; il ne donne
  aucun droit et ne remplace pas la réponse du serveur.
- Une clé tierce présente dans l'environnement parent est **supprimée**, pas
  ignorée : c'est ce qui empêche un repli silencieux.

## Voir aussi

- [`../PRODUIT.md`](../PRODUIT.md), [`ai.md`](ai.md), [`cli.md`](cli.md)
