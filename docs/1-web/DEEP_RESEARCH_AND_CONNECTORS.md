# Deep Research & Connecteurs Plugins (mAI 1.0.0) — Architecture

Cette note cartographie les points d'extension réels du dépôt et les écarts pris en compte pour l'intégration de **Deep Research (« Recherche approfondie »)** et des **Connecteurs Plugins** (GitHub, Google, Notion, Vercel et plugins personnalisés utilisateur).

## 1. Briques existantes réutilisées

| Domaine | Modules existants | Rôle |
|---|---|---|
| **Registre & manifestes** | `lib/tools-platform/{manifest,registry,permissions,audit,http-executor,community-store,iframe-bridge}.ts` | Manifestes versionnés `1.0.0`, 8 permissions granulaires, isolation secrets auteur/installateur, pont iframe sandboxé, audit unifié |
| **Intégrations & coffre** | `lib/integrations/{providers,token-catalog,repository,tokens,credential-envelope,status,account,token-connection}.ts`, `lib/mcp/encryption.ts` | Stockage AES-256-GCM (HKDF + AAD par `(provider, userId)` via `MCP_ENCRYPTION_KEY`), validation de jeton, refresh conditionnel |
| **OAuth & PKCE** | `lib/mcp/oauth/{shared,client-and-exchange}.ts`, `lib/plugins/core/oauth-state.ts` | Génération PKCE `S256`, state scellé HMAC/HKDF, nonce atomique Redis, validation HTTPS/SSRF |
| **Packs d'outils** | `lib/plugins/packs/**`, `lib/plugins/core/{catalog,server,tool-effect,user-plugin-tools}.ts`, `lib/plugins/shared/authorized-api.ts` | Catalogue généré (`pnpm plugins:gen`), garde d'effet `read`/`write`, appels HTTP bornés |
| **Recherche & sécurité** | `lib/search/{you-client,sources,index-query,types,alerts-logic}.ts`, `lib/security/{untrusted-content,origine-confiance,cron-auth}.ts`, `lib/web/{safe-fetch,ssrf}.ts` | Recherche web/news/arXiv/Wikipedia, neutralisation `[DONNÉE NON FIABLE]`, protection SSRF DNS-pinned |
| **Export & artefacts** | `lib/export/document-export/{pdf,docx,html-text,shared}.ts`, `app/(chat)/api/document/export/route.ts`, `components/chat/artifact.tsx` | Artefacts texte persistés (`Document`), export Markdown/HTML/DOCX/PDF |
| **May** | `lib/may/{contracts,permissions,briefing,tasks,notifications,plugin-review,runtime-tools,settings,quota}.ts` | Fil unique, briefing quotidien atomique, tâches de fond, approbations `ApprovalRequest`, alertes urgentes push |
| **Plans & quotas** | `lib/plans/tier-limits.ts`, `lib/db/queries/chats/messages-and-usage.ts`, `lib/ai/internal-models.ts` | Quotas hebdomadaires en jetons (`reserveWeeklyTokenUsage`/`recordTokenUsage`/`releaseWeeklyTokenUsage`), routage invisible |
| **Ordonnancement** | `lib/cron/{schedule,ticks}.ts`, `app/api/cron/hourly/route.ts` | Réveils événementiels QStash + tick horaire unifié existant |

## 2. Écarts structurants traités

1. **Exécuteur REST déclaratif** : `executeDeclarativeHttpAction` n'était branché que sur `/api/apps/[id]/test` et utilisait une `Map` mémoire. Il est désormais adossé à Redis (repli mémoire) et câblé via `lib/tools-platform/runtime-bridge.ts` dans Chat, Agent, Plan (lecture seule) et May.
2. **Garde de mode `may`** : `evaluateToolAccess` traitait `may` comme `agent`. Une branche explicite `mode === "may"` impose désormais l'opt-in par connecteur (`MaySettings.connectorWriteCategories`, défaut `false`) et bloque à jamais l'auto-exécution des actions `delete`, `sensitive`, `external_send`, `payment`, `permission_change`, `security_change`.
3. **Mode Plan exécutable** : `/api/plan` n'exposait les outils autorisés que comme note texte. Il reçoit désormais les outils de lecture seule filtrés côté serveur.
4. **Isolation stricte de l'index connecteurs** : contrairement à `lib/search/index-query.ts` (qui agrège `id`, `email`, `username` pour les tables historiques), `ConnectorIndexItem` filtre exclusivement sur l'identifiant canonique `users.id`.
5. **Authentification hybride** : les connecteurs intégrés (GitHub, Google, Notion, Vercel) supportent OAuth / GitHub App en flux principal dès que les variables d'environnement correspondantes sont présentes, avec repli jeton personnel (PAT) conservé pour GitHub, Notion et Vercel.
6. **Indexation plein texte** : aucun `pgvector` n'étant présent dans l'application, l'index repose sur PostgreSQL `tsvector` + GIN (`french` + `simple`) avec quotas bornés par forfait.
7. **Export PDF** : `markdownToPdf` existait déjà mais n'était pas exposé sur `/api/document/export`. Il est activé avec liens cliquables pour les citations.
8. **Ordonnanceur** : `app/api/cron/hourly/route.ts` coexiste avec QStash (`lib/cron/schedule.ts`). Deep Research utilise des jobs persistés + QStash événementiel (reprise à la réouverture en fallback) ; la synchronisation connecteurs privilégie les webhooks et n'ajoute un rattrapage sur `cron-hourly` que derrière le flag `FEATURE_CONNECTOR_SYNC_CRON` (désactivé par défaut).

## 3. Invariants de sécurité

- Aucun secret en clair (base, logs, audit, prompt, client, rapport).
- Aucun outil `merge` PR / `delete` / `push` GitHub, aucun outil d'envoi Gmail (`gmail.send`), aucune lecture ni écriture de variables d'environnement Vercel.
- Tout contenu externe encapsulé dans `[DONNÉE NON FIABLE] ... [/DONNÉE NON FIABLE]` via `wrapUntrustedContent`.
- Migrations additives idempotentes à partir de `0144` (`userId text`, zéro FK vers l'ancienne table `User` uuid), vérifiées par `scripts/check-db-schema.mjs`.
